"""The error contract of the 7 tools (SPEC-agent-tools, "Errors").

A tool that can't answer raises `ToolFailure`: the client gets a successful JSON-RPC result with
`isError: true` whose text is "<CODE>: <what happened> Next step: <what to do>". The six codes are
the API's own (`services/api/src/hakuba_api/contract.py`); a test keeps the two lists equal.
"""

import re
import threading
import time
from collections import OrderedDict
from collections.abc import Callable, Generator
from contextlib import contextmanager
from contextvars import ContextVar
from dataclasses import dataclass
from enum import StrEnum

from mcp.server.mcpserver.exceptions import ToolError

# Failed API calls in a row, in one session, before the breaker stops calling the API
BREAKER_FAILURES = 3
BREAKER_COOLDOWN_S = 30.0  # then one call is let through again
MAX_SESSIONS = 4096


class ErrorCode(StrEnum):
    UPSTREAM_TIMEOUT = "UPSTREAM_TIMEOUT"
    UPSTREAM_UNAVAILABLE = "UPSTREAM_UNAVAILABLE"
    NOT_FOUND = "NOT_FOUND"
    NO_DATA = "NO_DATA"
    SERVICE_ENDED = "SERVICE_ENDED"
    OUT_OF_SCOPE = "OUT_OF_SCOPE"


@dataclass(frozen=True)
class Policy:
    retries: int  # by this server, before the model sees the error
    next_step: str  # for the model


POLICY: dict[ErrorCode, Policy] = {
    ErrorCode.UPSTREAM_TIMEOUT: Policy(
        1,
        "Call this tool once more. If it fails again, tell the user this data could not be "
        "loaded; do not say that nothing was found.",
    ),
    ErrorCode.UPSTREAM_UNAVAILABLE: Policy(
        1,
        "Tell the user this data is unavailable right now; do not guess it and do not say that "
        "nothing was found.",
    ),
    ErrorCode.NOT_FOUND: Policy(0, "Check the spelling or the id, then ask the user."),
    ErrorCode.NO_DATA: Policy(0, "Tell the user there is no data for this; do not estimate it."),
    ErrorCode.SERVICE_ENDED: Policy(
        0,
        "Tell the user the last bus has gone. For another day, call next_buses again with `at` "
        "on that day; do not present its times as today's.",
    ),
    ErrorCode.OUT_OF_SCOPE: Policy(
        0,
        "Tell the user these tools cover only Hakuba Valley and its shuttles; do not plan the "
        "rest of the trip from memory.",
    ),
}
UPSTREAM = frozenset({ErrorCode.UPSTREAM_TIMEOUT, ErrorCode.UPSTREAM_UNAVAILABLE})


class ToolFailure(ToolError):
    """A failure with one of the six codes."""

    def __init__(
        self,
        code: ErrorCode,
        message: str,
        *,
        next_step: str | None = None,
        retry_after_s: int | None = None,
    ) -> None:
        self.code = code
        self.retry_after_s = retry_after_s
        text = f"{code}: {message.rstrip('. ')}."
        if retry_after_s is not None:
            text += f" retryAfterSeconds: {retry_after_s}."
            next_step = f"Wait {retry_after_s} s before calling again. " + (
                next_step or POLICY[code].next_step
            )
        super().__init__(f"{text} Next step: {next_step or POLICY[code].next_step}")


_CODE = re.compile(rf"\b({'|'.join(ErrorCode)}): ")


def code_of(text: str) -> ErrorCode | None:
    """The code in a tool error's text, which the SDK prefixes with the tool's name."""
    found = _CODE.search(text)
    return ErrorCode(found.group(1)) if found else None


# --- circuit breaker ----------------------------------------------------------------------------

# One stdio process serves one client, so "process" is a session. The public endpoint is stateless
# and has no session id: remote.app names one per client address, Ask one per question.
session: ContextVar[str] = ContextVar("session", default="process")


@contextmanager
def in_session(name: str) -> Generator[None]:
    token = session.set(name)
    try:
        yield
    finally:
        session.reset(token)


class Breaker:
    """Counts failed API calls in a row per session, and opens at BREAKER_FAILURES."""

    def __init__(self, clock: Callable[[], float] = time.monotonic) -> None:
        self._clock = clock
        self._lock = threading.Lock()
        self._failed: OrderedDict[str, tuple[int, float]] = OrderedDict()

    def check(self) -> None:
        """Raise while open. After the cooldown calls go through; one more failure reopens it."""
        with self._lock:
            count, at = self._failed.get(session.get(), (0, 0.0))
            wait = at + BREAKER_COOLDOWN_S - self._clock()
        if count >= BREAKER_FAILURES and wait > 0:
            raise ToolFailure(
                ErrorCode.UPSTREAM_UNAVAILABLE,
                f"Not called: the last {count} calls to the Hakuba API failed, so it is being "
                "left alone for a moment",
                retry_after_s=max(1, round(wait)),
            )

    def failed(self) -> None:
        with self._lock:
            key = session.get()
            count = self._failed.get(key, (0, 0.0))[0]
            self._failed[key] = (count + 1, self._clock())
            self._failed.move_to_end(key)
            while len(self._failed) > MAX_SESSIONS:
                self._failed.popitem(last=False)

    def answered(self) -> None:
        with self._lock:
            self._failed.pop(session.get(), None)

    def reset(self) -> None:
        with self._lock:
            self._failed.clear()


breaker = Breaker()
