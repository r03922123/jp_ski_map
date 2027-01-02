import ParchmentPage from "../parchment/page";
import "./indie.css";

export const metadata = { title: "Hakuba Valley · Night atlas" };

export default function IndiePage({
  params,
  searchParams,
}: PageProps<"/indie">) {
  return (
    <div className="night-atlas">
      <ParchmentPage
        params={params}
        searchParams={searchParams.then((query) => ({ open: "1", ...query }))}
      />
    </div>
  );
}
