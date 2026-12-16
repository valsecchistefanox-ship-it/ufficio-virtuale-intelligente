import { createFileRoute, redirect, useNavigate } from "@tanstack/react-router";
import { Office } from "@/components/office/Office";
import { demoData } from "@/lib/office/demo";
import { isSection, pageNumber, querySchema, titles } from "@/lib/office/model";

export const Route = createFileRoute("/demo/$section")({
  validateSearch: (search: Record<string, unknown>) => {
    const rawPage = search["page"];
    const parsed = querySchema.safeParse({
      q: typeof search["q"] === "string" ? search["q"] : undefined,
      page:
        typeof rawPage === "number"
          ? rawPage
          : typeof rawPage === "string" && rawPage.trim() !== ""
            ? Number(rawPage)
            : undefined,
    });
    return parsed.success ? parsed.data : {};
  },
  beforeLoad: ({ params }) => {
    if (!isSection(params.section)) {
      throw redirect({
        to: "/demo/$section",
        params: { section: "panoramica" },
      });
    }
  },
  head: ({ params }) => {
    const title = isSection(params.section)
      ? `${titles[params.section]} (Demo) — Ufficio`
      : "Demo — Ufficio";
    return {
      meta: [
        { title },
        {
          name: "description",
          content: "Modalità dimostrativa dell'ufficio virtuale con dati di esempio.",
        },
      ],
    };
  },
  component: DemoSectionPage,
});

function DemoSectionPage() {
  const { section } = Route.useParams();
  const search = Route.useSearch();
  const navigate = useNavigate();

  const currentSection = isSection(section) ? section : "panoramica";
  const q = search.q ?? "";
  const page = pageNumber(search.page);

  return (
    <Office
      data={demoData}
      section={currentSection}
      demo
      q={q}
      page={page}
      onSearch={(nextQ) =>
        navigate({
          to: "/demo/$section",
          params: { section: currentSection },
          search: nextQ ? { q: nextQ, page: 1 } : {},
        })
      }
      onPage={(nextPage) =>
        navigate({
          to: "/demo/$section",
          params: { section: currentSection },
          search: { ...(q ? { q } : {}), page: nextPage },
        })
      }
    />
  );
}
