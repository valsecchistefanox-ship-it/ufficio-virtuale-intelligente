import { demoDate } from "./workspace-store";
import { emptyEntry, type Entry, type Kind, type OfficeData, baseSettings } from "./model";
function item(
  kind: Kind,
  id: string,
  title: string,
  detail: string,
  extra: Partial<Entry> = {},
): Entry {
  return { ...emptyEntry(kind), id, title, detail, ...extra };
}
export const demoData: OfficeData = {
  settings: baseSettings,
  total: 6,
  skills: [],
  summary: { clients: 24, jobs: 12, quotes: 5, receivables: 14850, overdue: 2, today: 3 },
  items: {
    clienti: [
      item("clienti", "c1", "Marco Rossi", "Villa a Lecco", {
        email: "",
        notes: "Rilievo serramenti per ristrutturazione.",
      }),
      item("clienti", "c2", "Laura Bianchi", "Appartamento a Como"),
      item("clienti", "c3", "Studio Arch. Colombo", "Studio di architettura · Milano"),
      item("clienti", "c4", "Paolo Riva", "Abitazione a Monza"),
      item("clienti", "c5", "Condominio Le Betulle", "Amministrazione · Lecco"),
    ],
    lavori: [
      item("lavori", "l1", "Serramenti villa Rossi", "Marco Rossi", {
        amount: 8450,
        status: "In produzione",
        category: "Serramenti",
        date: demoDate(6),
      }),
      item("lavori", "l2", "Box doccia su misura", "Laura Bianchi", {
        amount: 1850,
        status: "Preventivo",
        category: "Box doccia",
        date: demoDate(3),
      }),
      item("lavori", "l3", "Parapetto in vetro terrazzo", "Studio Arch. Colombo", {
        amount: 4200,
        status: "Inviato",
        category: "Parapetti",
        date: demoDate(7),
      }),
      item("lavori", "l4", "Sostituzione 4 finestre", "Paolo Riva", {
        amount: 5600,
        status: "Accettato",
        category: "Serramenti",
        date: demoDate(8),
      }),
    ],
    agenda: [
      item("agenda", "a1", "Sopralluogo villa Rossi", "Marco Rossi", {
        time: "09:00",
        date: demoDate(0),
        location: "Lecco",
        category: "Sopralluogo",
      }),
      item("agenda", "a2", "Posa box doccia", "Laura Bianchi", {
        time: "11:30",
        date: demoDate(0),
        location: "Como",
        category: "Posa",
      }),
      item("agenda", "a3", "Incontro progetto parapetti", "Studio Arch. Colombo", {
        time: "15:00",
        date: demoDate(0),
        location: "In ufficio",
        category: "Incontro",
      }),
    ],
    fatture: [
      item("fatture", "f1", `F-${new Date().getFullYear()}-042 · Saldo serramenti`, "Marco Rossi", {
        amount: 6400,
        date: demoDate(-5),
        status: "Da incassare",
      }),
      item(
        "fatture",
        "f2",
        `F-${new Date().getFullYear()}-043 · Acconto parapetto`,
        "Studio Arch. Colombo",
        {
          amount: 2450,
          date: demoDate(-3),
        },
      ),
      item("fatture", "f3", `F-${new Date().getFullYear()}-044 · Posa finestre`, "Paolo Riva", {
        amount: 6000,
        date: demoDate(7),
      }),
    ],
    listino: [
      item("listino", "p1", "Finestra PVC 120 × 140", "Listino di esempio", {
        amount: 480,
        category: "Serramenti",
      }),
      item("listino", "p2", "Box doccia vetro 8 mm", "Listino di esempio", {
        amount: 850,
        category: "Box doccia",
      }),
      item("listino", "p3", "Parapetto vetro stratificato / ml", "Listino di esempio", {
        amount: 320,
        category: "Parapetti",
      }),
    ],
    email: [
      item("email", "e1", "Il tuo preventivo per il box doccia", "Laura Bianchi", {
        notes:
          "Buongiorno Laura,\ncome concordato, stiamo preparando il preventivo per il box doccia su misura. Rimaniamo a disposizione per definire finiture e tempi.\nCordiali saluti",
      }),
      item("email", "e2", "Conferma sopralluogo", "Marco Rossi", {
        notes:
          "Buongiorno Marco,\nLe confermiamo il sopralluogo concordato. La contatteremo per verificare gli ultimi dettagli.\nCordiali saluti",
      }),
    ],
  },
};
