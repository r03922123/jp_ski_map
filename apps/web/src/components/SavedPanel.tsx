"use client";

import { useState } from "react";
import { LIST_ICONS } from "@/components/ListPicker";
import { useI18n } from "@/lib/i18n";
import { japanIdOf } from "@/lib/japan";
import { shownName } from "@/lib/place-name";
import {
  deleteList,
  findPlace,
  hotelOf,
  type SavedPlace,
  savedStore,
  setListHidden,
  setNote,
  toggleInList,
  useSaved,
} from "@/lib/saved-places";
import { encodeList, shareUrl } from "@/lib/saved-share";

type Props = {
  onStartFrom: (place: SavedPlace) => void;
  onGoHere: (place: SavedPlace) => void;
  /** a resort outside the valley: its card, for no trip leads there */
  onSeeJapan: (resortId: string) => void;
  onClose: () => void;
  /** "Go here" needs walk mode; shuttles only serve resorts. */
  canGoHere: boolean;
  /** Open straight to this place (a saved marker tapped on the map). */
  focusId?: string | null;
  /** T5: a one-line status at the top, e.g. what an import added */
  notice?: string | null;
};

/** Google's "Saved" tab: lists → places → start from / go here. */
export function SavedPanel({
  onStartFrom,
  onGoHere,
  onSeeJapan,
  onClose,
  canGoHere,
  focusId = null,
  notice = null,
}: Props) {
  const { t } = useI18n();
  const state = useSaved();
  const [openList, setOpenList] = useState<string | null>(null);
  const focused = focusId ? findPlace(state, focusId) : undefined;
  const list = state.lists.find((l) => l.id === openList);
  const hotel = hotelOf(state);
  const actions = { onStartFrom, onGoHere, onSeeJapan, canGoHere };
  const [shared, setShared] = useState<string | null>(null);

  async function share(listId: string, name: string) {
    const url = shareUrl(window.location.origin, encodeList(state, listId));
    try {
      if (navigator.share) {
        await navigator.share({ title: `Hakuba: ${name}`, url });
        return;
      }
      await navigator.clipboard.writeText(url);
      setShared(t.linkCopied);
    } catch {
      setShared(url); // share sheet dismissed or clipboard blocked: show the link
    }
  }

  return (
    <section aria-label={t.saved} className="flex flex-col gap-3">
      <div className="flex items-center gap-2">
        {list && (
          <button
            type="button"
            aria-label={t.backToLists}
            className="rounded-full px-2 hover:bg-muted"
            onClick={() => setOpenList(null)}
          >
            ←
          </button>
        )}
        <h2 className="flex-1 font-semibold">
          {list
            ? `${LIST_ICONS[list.icon]} ${t.listNames[list.id] ?? list.name}`
            : t.savedTitle}
        </h2>
        <button
          type="button"
          aria-label={t.closeSaved}
          className="rounded-full px-2 text-muted-foreground hover:bg-muted"
          onClick={onClose}
        >
          ✕
        </button>
      </div>

      {notice && (
        <output className="block rounded-lg bg-accent px-3 py-2 text-sm">
          {notice}
        </output>
      )}

      {focused && openList === null && (
        <ul>
          <PlaceItem place={focused} {...actions} />
        </ul>
      )}

      {list ? (
        <ul className="flex flex-col gap-2">
          {state.places
            .filter((p) => p.lists.includes(list.id))
            .map((p) => (
              <PlaceItem
                key={p.id}
                place={p}
                {...actions}
                removeLabel={t.removeFrom(t.listNames[list.id] ?? list.name)}
                onRemove={() =>
                  savedStore.update((s) => toggleInList(s, p, list.id))
                }
              />
            ))}
          {!state.places.some((p) => p.lists.includes(list.id)) && (
            <p className="text-sm text-muted-foreground">{t.listEmpty}</p>
          )}
          {state.places.some((p) => p.lists.includes(list.id)) && (
            <button
              type="button"
              className="self-start text-sm text-primary underline"
              onClick={() => share(list.id, list.name)}
            >
              {t.shareList}
            </button>
          )}
          {shared && (
            <output className="block break-all text-xs text-muted-foreground">
              {shared}
            </output>
          )}
        </ul>
      ) : (
        <>
          {hotel && (
            <button
              type="button"
              className="flex items-center gap-3 rounded-lg border px-3 py-2 text-left text-sm hover:bg-muted"
              onClick={() => onStartFrom(hotel)}
            >
              <span aria-hidden="true">🏨</span>
              <span className="min-w-0 flex-1">
                <span className="block font-medium">{t.chipMyHotel}</span>
                <span className="block truncate text-muted-foreground">
                  {hotel.name}
                </span>
              </span>
            </button>
          )}
          <ul className="flex flex-col">
            {state.lists.map((l) => {
              const count = state.places.filter((p) =>
                p.lists.includes(l.id),
              ).length;
              return (
                <li key={l.id} className="flex items-center gap-1">
                  <button
                    type="button"
                    className="flex min-w-0 flex-1 items-center gap-3 rounded-md px-1 py-2 text-left text-sm hover:bg-muted"
                    onClick={() => setOpenList(l.id)}
                  >
                    <span aria-hidden="true">{LIST_ICONS[l.icon]}</span>
                    <span className="min-w-0 flex-1 truncate">
                      {t.listNames[l.id] ?? l.name}
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {t.placesCount(count)}
                    </span>
                  </button>
                  <label
                    className="flex items-center px-1"
                    title={t.showOnMapTitle}
                  >
                    <input
                      type="checkbox"
                      aria-label={t.showNameOnMap(t.listNames[l.id] ?? l.name)}
                      checked={!l.hidden}
                      onChange={(e) =>
                        savedStore.update((s) =>
                          setListHidden(s, l.id, !e.target.checked),
                        )
                      }
                    />
                  </label>
                  {!l.builtIn && (
                    <button
                      type="button"
                      aria-label={t.deleteListNamed(l.name)}
                      className="rounded-full px-2 text-muted-foreground hover:bg-muted"
                      onClick={() =>
                        savedStore.update((s) => deleteList(s, l.id))
                      }
                    >
                      🗑
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
          <p className="text-xs text-muted-foreground">{t.savedOnDevice}</p>
        </>
      )}
    </section>
  );
}

function PlaceItem({
  place,
  onStartFrom,
  onGoHere,
  onSeeJapan,
  canGoHere,
  removeLabel,
  onRemove,
}: {
  place: SavedPlace;
  onStartFrom: (p: SavedPlace) => void;
  onGoHere: (p: SavedPlace) => void;
  onSeeJapan: (resortId: string) => void;
  canGoHere: boolean;
  removeLabel?: string;
  onRemove?: () => void;
}) {
  const { locale, t } = useI18n();
  const japanId = japanIdOf(place.id);
  const [note, setNoteText] = useState(place.note ?? "");
  return (
    <li
      aria-label={place.name}
      className="flex flex-col gap-1.5 rounded-lg border px-3 py-2 text-sm"
    >
      <div className="flex items-center gap-2">
        <span className="min-w-0 flex-1 truncate font-medium">
          {place.label === "hotel" && <span aria-hidden="true">🏨 </span>}
          {place.name}
        </span>
        {onRemove && removeLabel && (
          <button
            type="button"
            aria-label={removeLabel}
            className="rounded-full px-2 text-muted-foreground hover:bg-muted"
            onClick={onRemove}
          >
            ✕
          </button>
        )}
      </div>
      <input
        aria-label={t.noteLabel}
        placeholder={t.addNote}
        maxLength={140}
        className="rounded-md border bg-background px-2 py-1 text-xs"
        value={note}
        onChange={(e) => setNoteText(e.target.value)}
        onBlur={() => savedStore.update((s) => setNote(s, place.id, note))}
      />
      {japanId !== null ? (
        <button
          type="button"
          className="self-start rounded-full bg-primary px-3 py-1 text-xs font-medium text-primary-foreground"
          onClick={() => onSeeJapan(japanId)}
        >
          {t.seeOnMap(shownName(place, locale, t))}
        </button>
      ) : (
        <div className="flex gap-2">
          <button
            type="button"
            className="rounded-full border px-3 py-1 text-xs font-medium hover:bg-muted"
            onClick={() => onStartFrom(place)}
          >
            {t.startFromHere}
          </button>
          <button
            type="button"
            disabled={!canGoHere}
            title={canGoHere ? undefined : t.switchToWalk}
            className="rounded-full bg-primary px-3 py-1 text-xs font-medium text-primary-foreground disabled:opacity-50"
            onClick={() => onGoHere(place)}
          >
            {t.goHere}
          </button>
        </div>
      )}
    </li>
  );
}
