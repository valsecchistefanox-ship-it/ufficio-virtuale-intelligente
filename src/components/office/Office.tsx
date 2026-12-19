import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
  type ReactNode,
} from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  LayoutDashboard,
  Users,
  FileText,
  CalendarDays,
  Wallet,
  Mail,
  Plug,
  Settings2,
  ChevronDown,
  ArrowUpRight,
  ArrowRight,
  Plus,
  Search,
  Bell,
  Building2,
  Sparkles,
  ShieldCheck,
  Check,
  X,
  Send,
  MessageSquare,
  Code2,
  Ruler,
  Phone,
  LogOut,
  Menu,
  ChevronLeft,
  ChevronRight,
  Pencil,
  Trash2,
  Clock3,
  CircleHelp,
  CheckCheck,
  BriefcaseBusiness,
  Hammer,
  BarChart3,
  Printer,
  FolderKanban,
  ArrowRightLeft,
  AlertTriangle,
  Landmark,
  Globe,
  Inbox,
  Brain,
  Mic,
  MicOff,
  Paperclip,
  Volume2,
  VolumeX,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { extractPdfText } from "@/lib/knowledge/parsers/pdf";
import {
  saveEntry,
  deleteEntry,
  saveSkill,
  saveSettings,
  askAssistant,
  getMessages,
  importEntries,
  getHandoffs,
  createHandoff,
  updateHandoffStatus,
  importHandoffs,
  getWorkspaceExtensions,
  saveWorkspaceExtensions as saveWorkspaceExtensionsRemote,
} from "@/lib/office.functions";
import {
  assistants,
  titles,
  subtitles,
  isKind,
  emptyEntry,
  entrySchema,
  statusOptions,
  money,
  dateLabel,
  matchesEntryQuery,
  type EntryInput,
  type Entry,
  type Section,
  type Kind,
  type OfficeData,
  type AssistantId,
} from "@/lib/office/model";
import {
  analyzeOfficeAlerts,
  assistantLabel,
  buildHandoffDraft,
  defaultHandoffTemplates,
  planTeamHandoffs,
  type HandoffSuggestion,
  type TeamHandoff,
} from "@/lib/office/collaboration";
import {
  appointmentDraftFromJob,
  buildQuotePrintHtml,
  findClientForEntry,
  invoiceDraftFromJob,
} from "@/lib/office/workflows";
import { printHtmlDocument } from "@/lib/office/print";
import { speakText, stopSpeaking, useSpeechRecognition } from "@/lib/office/voice";
import {
  mergeWorkspaceExtensions,
  planOfficeImport,
  type OfficeBackup,
  type RestoreOutcome,
} from "@/lib/office/backup";
import {
  emptyWorkspaceExtensions,
  loadUserWorkspaceExtensions,
  loadWorkspaceExtensions,
  saveWorkspaceExtensions,
  type WorkspaceExtensions,
} from "@/lib/office/workspace-store";
import {
  fromCloudWorkspaceExtensions,
  toCloudWorkspaceExtensions,
  type CloudWorkspaceExtensions,
} from "@/lib/office/extensions";
import { ClientDossierModal } from "./ClientDossierModal";
import { ConfiguratorModal } from "./ConfiguratorModal";
import { Modal } from "./Modal";
import { QuoteAssistantPanel } from "./QuoteAssistantPanel";
import type { KnowledgeSearchHit } from "@/lib/knowledge/model";
import { ControlSection } from "./ControlSection";
import { KnowledgeSection } from "./KnowledgeSection";
import { OperationsSection } from "./OperationsSection";
import { TeamCollaborationHub } from "./TeamCollaborationHub";

const nav = [
  { section: "panoramica", icon: LayoutDashboard, label: "Panoramica" },
  { section: "impiegate", icon: Sparkles, label: "Le mie impiegate" },
  { section: "clienti", icon: Users, label: "Clienti" },
  { section: "lavori", icon: FileText, label: "Preventivi e ordini" },
  { section: "listino", icon: BriefcaseBusiness, label: "Listino prezzi" },
  { section: "agenda", icon: CalendarDays, label: "Agenda" },
  { section: "fatture", icon: Wallet, label: "Fatture e incassi" },
  { section: "email", icon: Mail, label: "Email" },
  { section: "operazioni", icon: Hammer, label: "Commesse e Rilievi" },
  { section: "controllo", icon: BarChart3, label: "Documenti e Controllo" },
  { section: "memoria", icon: Brain, label: "Memoria e Knowledge Base" },
] as const;
function Brand() {
  return (
    <div className="brand">
      <div className="brand-mark">
        <Building2 size={23} />
      </div>
      <span>
        ufficio<span className="brand-dot">.</span>
      </span>
    </div>
  );
}
export function OfficeLink({
  demo,
  section,
  children,
  className,
}: {
  demo: boolean;
  section: Section;
  children: ReactNode;
  className?: string;
}) {
  return demo ? (
    <Link to="/demo/$section" params={{ section }} className={className}>
      {children}
    </Link>
  ) : (
    <Link to="/ufficio/$section" params={{ section }} className={className}>
      {children}
    </Link>
  );
}
function Badge({ text }: { text: string }) {
  const tone = ["In produzione", "Accettato", "Pagata", "Fatto", "Attivo"].includes(text)
    ? "green"
    : ["Inviato", "Sopralluogo"].includes(text)
      ? "blue"
      : text === "Scaduta"
        ? "red"
        : "neutral";
  return (
    <span className={`badge ${tone}`}>
      <span />
      {text}
    </span>
  );
}
export function Office({
  data,
  section,
  demo = false,
  q = "",
  page = 1,
  onSearch,
  onPage,
}: {
  data: OfficeData;
  section: Section;
  demo?: boolean;
  q?: string;
  page?: number;
  onSearch: (q: string) => void;
  onPage: (p: number) => void;
}) {
  const [local, setLocal] = useState(data);
  const office = demo ? local : data;
  const [menu, setMenu] = useState(false);
  const [editor, setEditor] = useState<EntryInput | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [remove, setRemove] = useState<Entry | null>(null);
  const [skillId, setSkillId] = useState<AssistantId | null>(null);
  const [chatId, setChatId] = useState<AssistantId | null>(null);
  const [chatPrefill, setChatPrefill] = useState("");
  const [notice, setNoticeState] = useState<{
    text: string;
    tone: "success" | "error";
  } | null>(null);
  const setNotice = (text: string, tone: "success" | "error" = "success") =>
    setNoticeState(text ? { text, tone } : null);
  const [email, setEmail] = useState("");
  const [request, setRequest] = useState("");
  const [guide, setGuide] = useState(false);
  const [configOpen, setConfigOpen] = useState(false);
  const [dossierClient, setDossierClient] = useState<Entry | null>(null);
  const [profileId, setProfileId] = useState<string | null>(demo ? "demo" : null);
  const [extensionsReady, setExtensionsReady] = useState(demo);
  const [storageWarning, setStorageWarning] = useState<string | null>(null);
  const [extensions, setExtensions] = useState<WorkspaceExtensions>(() =>
    demo ? loadWorkspaceExtensions("demo", true) : emptyWorkspaceExtensions(),
  );
  const extensionsRef = useRef(extensions);
  extensionsRef.current = extensions;
  const profileRef = useRef<string | null>(profileId);
  profileRef.current = profileId;
  const cloudRevisionRef = useRef(0);
  const cloudAppliedRef = useRef<string | null>(null);
  const cloudSaveQueueRef = useRef<Promise<void>>(Promise.resolve());
  const qc = useQueryClient();
  const navigate = useNavigate();
  useEffect(() => {
    let active = true;
    if (demo) {
      setProfileId("demo");
      setExtensionsReady(true);
      return () => {
        active = false;
      };
    }
    setProfileId(null);
    setExtensionsReady(false);
    setStorageWarning(null);
    cloudRevisionRef.current = 0;
    cloudAppliedRef.current = null;
    cloudSaveQueueRef.current = Promise.resolve();
    supabase.auth
      .getUser()
      .then(({ data, error }) => {
        if (!active) return;
        if (error || !data.user?.id) {
          console.error("Office profile load failed", error);
          setNotice("Non riesco a preparare il tuo spazio di lavoro. Ricarica la pagina.", "error");
          return;
        }
        const user = data.user;
        setEmail(user.email ?? "");
        setProfileId(user.id);
        const localWorkspace = loadUserWorkspaceExtensions(user.id, user.email ?? undefined);
        extensionsRef.current = localWorkspace;
        setExtensions(localWorkspace);
      })
      .catch((error) => {
        if (!active) return;
        console.error("Office profile load failed", error);
        setNotice("Non riesco a preparare il tuo spazio di lavoro. Ricarica la pagina.", "error");
      });
    return () => {
      active = false;
    };
  }, [demo]);
  const storageScope = demo ? "demo" : profileId;
  const getExtensionsFn = useServerFn(getWorkspaceExtensions);
  const saveExtensionsFn = useServerFn(saveWorkspaceExtensionsRemote);
  const enqueueCloudSave = (snapshot: WorkspaceExtensions) => {
    if (demo || !profileId) return;
    const userId = profileId;
    let payload: CloudWorkspaceExtensions;
    try {
      payload = toCloudWorkspaceExtensions(snapshot);
    } catch (error) {
      console.error("Office workspace snapshot invalid", error);
      setStorageWarning(
        "Lo spazio di lavoro contiene dati non validi: salvataggio cloud non eseguito.",
      );
      return;
    }
    cloudSaveQueueRef.current = cloudSaveQueueRef.current
      .then(async () => {
        if (profileRef.current !== userId) return;
        const result = await saveExtensionsFn({
          data: { extensions: payload, expectedRevision: cloudRevisionRef.current },
        });
        if (profileRef.current !== userId) return;
        if (result.conflict) {
          setStorageWarning(
            "Un altro dispositivo ha aggiornato lo spazio di lavoro: ricarica la pagina per allineare le modifiche.",
          );
          return;
        }
        cloudRevisionRef.current = result.revision;
        setStorageWarning(null);
      })
      .catch((error) => {
        console.error("Office workspace cloud persist failed", error);
        if (profileRef.current !== userId) return;
        setStorageWarning(
          "Salvataggio cloud non riuscito: i dati restano salvati in questo browser. Esporta un backup o riprova più tardi.",
        );
      });
  };
  const updateExtensions = (
    updater: (prev: WorkspaceExtensions) => WorkspaceExtensions,
    activity?: { actor: string; action: string; detail: string },
  ): boolean => {
    if (!extensionsReady || !storageScope) {
      setNotice("Sto ancora preparando il tuo spazio di lavoro: riprova tra un istante.", "error");
      return false;
    }
    const prev = extensionsRef.current;
    const next = updater(prev);
    const withLog = activity
      ? {
          ...next,
          activities: [
            {
              id: crypto.randomUUID(),
              at: new Date().toISOString(),
              actor: activity.actor,
              action: activity.action,
              detail: activity.detail,
            },
            ...next.activities,
          ].slice(0, 80),
        }
      : next;
    if (!saveWorkspaceExtensions(storageScope, withLog)) {
      console.error("Office workspace persist failed: localStorage non disponibile o pieno.");
      const warning =
        "Modifica non salvata nello spazio locale del browser (archivio pieno o non disponibile). Esporta un backup prima di chiudere l’ufficio.";
      setStorageWarning(warning);
      setNotice(warning, "error");
      return false;
    }
    extensionsRef.current = withLog;
    setExtensions(withLog);
    if (demo) setStorageWarning(null);
    else enqueueCloudSave(withLog);
    return true;
  };
  const saveFn = useServerFn(saveEntry);
  const deleteFn = useServerFn(deleteEntry);
  const skillFn = useServerFn(saveSkill);
  const settingsFn = useServerFn(saveSettings);
  const getHandoffsFn = useServerFn(getHandoffs);
  const createHandoffFn = useServerFn(createHandoff);
  const updateHandoffStatusFn = useServerFn(updateHandoffStatus);
  const importHandoffsFn = useServerFn(importHandoffs);
  const extensionsQuery = useQuery({
    queryKey: ["office-extensions", profileId],
    queryFn: () => getExtensionsFn(),
    enabled: !demo && Boolean(profileId),
    retry: false,
    staleTime: Infinity,
  });
  const handoffsQuery = useQuery({
    queryKey: ["office-handoffs", profileId],
    queryFn: () => getHandoffsFn(),
    enabled: !demo && Boolean(profileId),
  });
  useEffect(() => {
    if (demo || !profileId) return;
    if (cloudAppliedRef.current === profileId) return;
    if (extensionsQuery.isSuccess) {
      cloudAppliedRef.current = profileId;
      const snapshot = extensionsQuery.data;
      if (snapshot?.extensions) {
        const hydrated = fromCloudWorkspaceExtensions(snapshot.extensions);
        cloudRevisionRef.current = snapshot.revision;
        const cached = saveWorkspaceExtensions(profileId, hydrated);
        extensionsRef.current = hydrated;
        setExtensions(hydrated);
        setStorageWarning(
          cached
            ? null
            : "Spazio cloud caricato, ma la cache locale del browser non è disponibile.",
        );
        setExtensionsReady(true);
      } else {
        cloudRevisionRef.current = snapshot?.revision ?? 0;
        setExtensionsReady(true);
        setStorageWarning(null);
        enqueueCloudSave(extensionsRef.current);
      }
      return;
    }
    if (extensionsQuery.isError) {
      cloudAppliedRef.current = profileId;
      setExtensionsReady(true);
      setStorageWarning(
        "Persistenza cloud non disponibile: per ora le modifiche restano salvate solo in questo browser. Esporta un backup o riprova più tardi.",
      );
    }
    // enqueueCloudSave and server functions are stable component closures for this render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [demo, profileId, extensionsQuery.isSuccess, extensionsQuery.isError, extensionsQuery.data]);
  useEffect(
    () => () => {
      profileRef.current = null;
    },
    [],
  );
  const serverHandoffs = handoffsQuery.data?.handoffs ?? [];
  const visibleHandoffs: TeamHandoff[] = demo ? extensions.handoffs : serverHandoffs;
  const setHandoffsCache = (handoffs: TeamHandoff[]) => {
    qc.setQueryData(["office-handoffs", profileId], { handoffs });
  };
  const invalidate = () => qc.invalidateQueries({ queryKey: ["office"] });
  const logActivity = (action: string, detail: string) => {
    updateExtensions((prev) => prev, {
      actor: office.settings.owner_name || "Titolare",
      action,
      detail,
    });
  };
  const importEntriesFn = useServerFn(importEntries);
  const restoreBackup = async (backup: OfficeBackup): Promise<RestoreOutcome> => {
    const plan = planOfficeImport(office, backup);
    const warnings: string[] = [];
    let imported = 0;
    let failed = 0;
    let duplicates = plan.duplicates;

    if (demo) {
      const restored = plan.entries.map<Entry>((entry) => ({
        ...entry,
        id: crypto.randomUUID(),
      }));
      setLocal((old) => {
        const items = { ...old.items };
        for (const entry of restored) {
          items[entry.kind] = [entry, ...items[entry.kind]];
        }
        const skills = [...old.skills];
        for (const skill of backup.skills) {
          if (!assistants.some((assistant) => assistant.id === skill.assistant_id)) {
            warnings.push(`Istruzioni ignorate per impiegata sconosciuta: ${skill.assistant_id}`);
            continue;
          }
          const content = skill.content.trim();
          if (content.length < 30 || content.length > 16000) {
            warnings.push(
              `Istruzioni non ripristinate per ${skill.assistant_id}: contenuto non valido.`,
            );
            continue;
          }
          const index = skills.findIndex((current) => current.assistant_id === skill.assistant_id);
          const restoredSkill = { assistant_id: skill.assistant_id, content };
          if (index >= 0) skills[index] = restoredSkill;
          else skills.push(restoredSkill);
        }
        return {
          ...old,
          items,
          skills,
          settings: backup.settings ?? old.settings,
        };
      });
      imported = restored.length;
    } else {
      for (let index = 0; index < plan.entries.length; index += 400) {
        const chunk = plan.entries.slice(index, index + 400);
        try {
          const result = await importEntriesFn({
            data: { entries: chunk, confirmed: true },
          });
          imported += result.imported;
          failed += result.failed;
          duplicates += result.skipped;
          warnings.push(...result.errors);
        } catch (error) {
          failed += chunk.length;
          warnings.push(
            error instanceof Error ? error.message : "Import delle schede non riuscito.",
          );
        }
      }
      if (backup.settings) {
        try {
          await settingsFn({ data: backup.settings });
        } catch (error) {
          warnings.push(
            error instanceof Error
              ? `Impostazioni non ripristinate: ${error.message}`
              : "Impostazioni non ripristinate.",
          );
        }
      }
      for (const skill of backup.skills) {
        if (!assistants.some((assistant) => assistant.id === skill.assistant_id)) {
          warnings.push(`Istruzioni ignorate per impiegata sconosciuta: ${skill.assistant_id}`);
          continue;
        }
        const content = skill.content.trim();
        if (content.length < 30 || content.length > 16000) {
          warnings.push(
            `Istruzioni non ripristinate per ${skill.assistant_id}: contenuto non valido.`,
          );
          continue;
        }
        try {
          await skillFn({
            data: {
              assistantId: skill.assistant_id as AssistantId,
              content,
            },
          });
        } catch (error) {
          warnings.push(
            error instanceof Error
              ? `Istruzioni non ripristinate: ${error.message}`
              : "Istruzioni non ripristinate.",
          );
        }
      }
      invalidate();
    }

    let extensionCount = 0;
    const restoredExtensions = backup.extensions;
    if (restoredExtensions) {
      // Authenticated handoffs live on the server only; never keep a second
      // local copy of the team handoff trail in the browser.
      const localExtensions: WorkspaceExtensions = demo
        ? restoredExtensions
        : { ...restoredExtensions, handoffs: [] };
      extensionCount = Object.values(localExtensions).reduce((sum, list) => sum + list.length, 0);
      if (extensionCount > 0) {
        const applied = updateExtensions(
          (prev) => mergeWorkspaceExtensions(prev, localExtensions),
          {
            actor: "Backup e ripristino",
            action: "Ripristinate voci locali",
            detail: `${extensionCount} voci${backup.exportedAt ? ` dal backup del ${backup.exportedAt.slice(0, 10)}` : ""}`,
          },
        );
        if (!applied) {
          extensionCount = 0;
          warnings.push(
            "Voci locali non ripristinate: lo spazio di archiviazione del browser non è disponibile o è pieno.",
          );
        }
      }
      if (!demo && restoredExtensions.handoffs.length > 0) {
        try {
          const importedHandoffs = await importHandoffsFn({
            data: { handoffs: restoredExtensions.handoffs },
          });
          setHandoffsCache(importedHandoffs.handoffs);
          extensionCount += importedHandoffs.imported;
        } catch (error) {
          warnings.push(
            error instanceof Error
              ? `Passaggi di consegne non ripristinati sul server: ${error.message}`
              : "Passaggi di consegne non ripristinati sul server.",
          );
        }
      }
    }

    return {
      imported,
      failed,
      duplicates,
      extensions: extensionCount,
      warnings,
    };
  };
  const saving = useMutation({
    mutationFn: saveFn,
    onSuccess: () => {
      invalidate();
      setEditor(null);
      setConfirm(false);
      setNotice("Salvato nel tuo ufficio.");
    },
    onError: (e) =>
      setNotice(e instanceof Error ? e.message : "Salvataggio non riuscito.", "error"),
  });
  const deleting = useMutation({
    mutationFn: deleteFn,
    onSuccess: () => {
      invalidate();
      setRemove(null);
      setEditor(null);
      setNotice("Scheda eliminata.");
    },
    onError: () => setNotice("Non riesco a eliminare la scheda.", "error"),
  });
  const skillSaving = useMutation({
    mutationFn: skillFn,
    onSuccess: () => {
      invalidate();
      setSkillId(null);
      setNotice("Istruzioni dell’impiegata aggiornate.");
    },
    onError: () => setNotice("Non riesco a salvare le istruzioni.", "error"),
  });
  const settingsSaving = useMutation({
    mutationFn: settingsFn,
    onSuccess: () => {
      invalidate();
      setNotice("Il tuo ufficio è stato personalizzato.");
    },
    onError: () => setNotice("Verifica i recapiti e riprova.", "error"),
  });
  const edit = (entry: EntryInput) => {
    setEditor(entry);
    setConfirm(false);
    setNotice("");
  };
  const newItem = (kind: Kind) => edit(emptyEntry(kind));
  const chat = (id: AssistantId, prefill = "") => {
    setChatId(id);
    setChatPrefill(prefill);
  };
  const confirmHandoff = async (
    from: AssistantId,
    suggestion: HandoffSuggestion,
    message: string,
    openChat: boolean,
  ): Promise<boolean> => {
    const openTargetChat = (context: string) => {
      if (openChat) {
        setChatPrefill(context);
        setChatId(suggestion.to);
        setNotice(
          `Passaggio creato: chat di ${assistantLabel(suggestion.to)} aperta con il contesto completo.`,
        );
      } else {
        setChatId(null);
        setNotice(`Passaggio di consegne creato per ${assistantLabel(suggestion.to)}.`);
      }
    };
    if (demo) {
      const draft = buildHandoffDraft({
        from,
        to: suggestion.to,
        reason: suggestion.reason,
        message,
        office,
      });
      const handoff: TeamHandoff = {
        id: crypto.randomUUID(),
        from,
        to: suggestion.to,
        title: draft.title,
        context: draft.context,
        status: "Da prendere in carico",
        createdAt: new Date().toISOString(),
        ...(draft.relatedClient ? { relatedClient: draft.relatedClient } : {}),
        ...(draft.relatedJob ? { relatedJob: draft.relatedJob } : {}),
      };
      const saved = updateExtensions(
        (prev) => ({ ...prev, handoffs: [handoff, ...prev.handoffs] }),
        {
          actor: `${assistantLabel(from)} -> ${assistantLabel(suggestion.to)}`,
          action: "Passaggio incarico confermato dall’AI",
          detail: draft.title,
        },
      );
      if (!saved) return false;
      openTargetChat(draft.context);
      return true;
    }
    try {
      const result = await createHandoffFn({
        data: {
          from,
          to: suggestion.to,
          reason: suggestion.reason,
          message,
        },
      });
      setHandoffsCache(result.handoffs);
      logActivity(
        `Passaggio incarico confermato dall’AI`,
        `${assistantLabel(from)} -> ${assistantLabel(suggestion.to)}: ${result.handoff.title}`,
      );
      openTargetChat(result.handoff.context);
      return true;
    } catch (error) {
      setNotice(
        error instanceof Error
          ? `Non riesco a creare il passaggio di consegne: ${error.message}`
          : "Non riesco a creare il passaggio di consegne.",
        "error",
      );
      return false;
    }
  };
  const addManualHandoff = async (handoff: TeamHandoff): Promise<boolean> => {
    if (demo) {
      const saved = updateExtensions(
        (prev) => ({ ...prev, handoffs: [handoff, ...prev.handoffs] }),
        {
          actor: `${assistantLabel(handoff.from)} -> ${assistantLabel(handoff.to)}`,
          action: "Passaggio incarico tra colleghe",
          detail: handoff.title,
        },
      );
      if (!saved) return false;
      setNotice(`Passaggio di consegne inviato a ${assistantLabel(handoff.to)}.`);
      return true;
    }
    try {
      const result = await createHandoffFn({
        data: {
          from: handoff.from,
          to: handoff.to,
          title: handoff.title,
          context: handoff.context,
          ...(handoff.relatedClient ? { relatedClient: handoff.relatedClient } : {}),
          ...(handoff.relatedJob ? { relatedJob: handoff.relatedJob } : {}),
        },
      });
      setHandoffsCache(result.handoffs);
      logActivity(
        "Passaggio incarico tra colleghe",
        `${assistantLabel(handoff.from)} -> ${assistantLabel(handoff.to)}: ${result.handoff.title}`,
      );
      setNotice(`Passaggio di consegne salvato per ${assistantLabel(handoff.to)}.`);
      return true;
    } catch (error) {
      setNotice(
        error instanceof Error
          ? `Non riesco a salvare il passaggio di consegne: ${error.message}`
          : "Non riesco a salvare il passaggio di consegne.",
        "error",
      );
      return false;
    }
  };
  const cycleHandoffStatus = async (id: string): Promise<void> => {
    if (demo) {
      updateExtensions((prev) => ({
        ...prev,
        handoffs: prev.handoffs.map((h) =>
          h.id === id
            ? {
                ...h,
                status:
                  h.status === "Da prendere in carico"
                    ? "In lavorazione"
                    : h.status === "In lavorazione"
                      ? "Completato"
                      : "Da prendere in carico",
              }
            : h,
        ),
      }));
      return;
    }
    try {
      const result = await updateHandoffStatusFn({ data: { id } });
      setHandoffsCache(result.handoffs);
      logActivity("Aggiornato passaggio di consegne", result.handoff.title);
    } catch (error) {
      setNotice(
        error instanceof Error
          ? `Non riesco ad aggiornare il passaggio di consegne: ${error.message}`
          : "Non riesco ad aggiornare il passaggio di consegne.",
        "error",
      );
    }
  };
  const submitSave = () => {
    if (!editor) return;
    const savedTitle = editor.title;
    const savedKind = editor.kind;
    if (demo) {
      const logged = updateExtensions((prev) => prev, {
        actor: office.settings.owner_name || "Titolare",
        action: `Salvataggio ${savedKind}`,
        detail: savedTitle,
      });
      if (!logged) return;
      const entry = { ...editor, id: editor.id ?? crypto.randomUUID() };
      setLocal((old) => ({
        ...old,
        items: {
          ...old.items,
          [entry.kind]: old.items[entry.kind].some((e) => e.id === entry.id)
            ? old.items[entry.kind].map((e) => (e.id === entry.id ? entry : e))
            : [entry, ...old.items[entry.kind]],
        },
      }));
      setEditor(null);
      setConfirm(false);
      setNotice("Esempio salvato nella demo. I dati dimostrativi si ripristinano ricaricando.");
    } else {
      saving.mutate(
        { data: { entry: editor, confirmed: true } },
        { onSuccess: () => logActivity(`Salvataggio ${savedKind}`, savedTitle) },
      );
    }
  };
  const handleDelete = () => {
    if (!remove) return;
    const removedKind = remove.kind;
    const removedTitle = remove.title;
    const removedId = remove.id;
    if (demo) {
      const logged = updateExtensions((prev) => prev, {
        actor: office.settings.owner_name || "Titolare",
        action: `Eliminazione ${removedKind}`,
        detail: removedTitle,
      });
      if (!logged) return;
      setLocal((old) => ({
        ...old,
        items: {
          ...old.items,
          [remove.kind]: old.items[remove.kind].filter((e) => e.id !== remove.id),
        },
      }));
      setRemove(null);
      setEditor(null);
    } else {
      deleting.mutate(
        { data: { kind: removedKind, id: removedId, confirmed: true } },
        {
          onSuccess: () => logActivity(`Eliminazione ${removedKind}`, removedTitle),
        },
      );
    }
  };
  const logout = async () => {
    profileRef.current = null;
    await qc.cancelQueries();
    qc.clear();
    await supabase.auth.signOut();
    navigate({ to: "/auth", replace: true });
  };
  const goChat = (e: FormEvent) => {
    e.preventDefault();
    if (request.trim()) {
      chat("sofia", request);
      setRequest("");
    }
  };
  const [today, setToday] = useState(() => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  });
  const daily = office.items.agenda
    .filter((a) => a.date === today)
    .sort((a, b) => a.time.localeCompare(b.time));
  const alerts = analyzeOfficeAlerts(office, today);
  const listEntries = isKind(section)
    ? demo
      ? office.items[section].filter((e) => matchesEntryQuery(e, q))
      : office.items[section]
    : [];
  const printJob = (job: Entry) => {
    try {
      const client = findClientForEntry(office, job);
      const html = buildQuotePrintHtml(office, job, client);
      const started = printHtmlDocument(html, {
        onError: (message) => setNotice(`Stampa non avviata: ${message}`, "error"),
        onSuccess: () => {
          logActivity("Generato preventivo PDF/stampa", job.title);
        },
      });
      if (!started) return;
    } catch (error) {
      setNotice(
        error instanceof Error ? `Stampa non avviata: ${error.message}` : "Stampa non avviata.",
        "error",
      );
    }
  };
  return (
    <div className="office-app">
      <aside className={`sidebar ${menu ? "open" : ""}`}>
        <div className="side-top">
          <Link to="/" aria-label="Ufficio, pagina iniziale">
            <Brand />
          </Link>
          <button
            className="icon-button mobile-only"
            aria-label="Chiudi menu"
            onClick={() => setMenu(false)}
          >
            <X size={20} />
          </button>
        </div>
        <OfficeLink demo={demo} section="impostazioni" className="workspace-switch">
          <span className="workspace-icon">
            <Building2 size={18} />
          </span>
          <span>
            <strong>{office.settings.name}</strong>
            <small>Spazio di lavoro</small>
          </span>
          <ChevronDown size={15} />
        </OfficeLink>
        <div className="nav-caption">IL TUO SPAZIO</div>
        <nav aria-label="Navigazione principale">
          {nav.map(({ section: s, icon: Icon, label }) => (
            <OfficeLink
              key={s}
              demo={demo}
              section={s}
              className={`nav-item ${s === section ? "active" : ""}`}
            >
              <Icon size={19} />
              <span>{label}</span>
              {s === "impiegate" && <span className="nav-count">4</span>}
              {s === "email" && office.items.email.length > 0 && (
                <span className="nav-count">{office.items.email.length}</span>
              )}
            </OfficeLink>
          ))}
        </nav>
        <div className="side-bottom">
          <OfficeLink
            demo={demo}
            section="collegamenti"
            className={`nav-item ${section === "collegamenti" ? "active" : ""}`}
          >
            <Plug size={19} />
            <span>Collegamenti</span>
          </OfficeLink>
          <OfficeLink
            demo={demo}
            section="impostazioni"
            className={`nav-item ${section === "impostazioni" ? "active" : ""}`}
          >
            <Settings2 size={19} />
            <span>Impostazioni</span>
          </OfficeLink>
          <div className="side-help">
            <span className="mini-spark">
              <Sparkles size={18} />
            </span>
            <strong>Il tuo nuovo modo di lavorare</strong>
            <p>Tu decidi. Le tue impiegate ti aiutano a fare il resto.</p>
            <button onClick={() => setGuide(true)}>
              Come funziona <ArrowUpRight size={14} />
            </button>
          </div>
          <div className="user-block">
            <div className="user-avatar">
              {(office.settings.owner_name || email || "SV").slice(0, 2).toUpperCase()}
            </div>
            <span>
              <strong>{office.settings.owner_name || "Il tuo account"}</strong>
              <small>{demo ? "Ufficio dimostrativo" : "Ufficio personale"}</small>
            </span>
            {demo ? (
              <Link to="/auth" aria-label="Accedi al tuo ufficio">
                <ArrowRight size={17} />
              </Link>
            ) : (
              <button className="icon-button" aria-label="Esci dal tuo ufficio" onClick={logout}>
                <LogOut size={17} />
              </button>
            )}
          </div>
        </div>
      </aside>
      {menu && (
        <button
          className="menu-backdrop"
          aria-label="Chiudi navigazione"
          onClick={() => setMenu(false)}
        />
      )}
      <div className="main-wrap">
        <header className="topbar">
          <div className="breadcrumb">
            <button
              className="icon-button mobile-only"
              aria-label="Apri menu"
              onClick={() => setMenu(true)}
            >
              <Menu size={22} />
            </button>
            <span>Il mio ufficio</span>
            <ChevronRight size={13} />
            <strong>{titles[section]}</strong>
          </div>
          <div className="top-actions">
            {demo && (
              <span className="prototype-label">
                <span />
                Ambiente demo
              </span>
            )}
            <button
              className="icon-button"
              aria-label="Apri promemoria"
              onClick={() =>
                setNotice(
                  alerts.length
                    ? `${alerts.length} segnalazioni attive: ${alerts[0]!.title}.`
                    : "Non ci sono promemoria urgenti.",
                )
              }
            >
              <Bell size={19} />
              {alerts.length > 0 && <i />}
            </button>
            <div className="top-avatar">
              {(office.settings.owner_name || "SV").slice(0, 2).toUpperCase()}
            </div>
          </div>
        </header>
        <main className="office-main">
          {demo && (
            <div className="demo-banner">
              <span>
                <span className="demo-dot" />
                Stai esplorando un ufficio di esempio. Nessun dato reale è collegato.
              </span>
              <Link
                to={email ? "/ufficio/$section" : "/auth"}
                params={email ? { section: "panoramica" } : {}}
              >
                {" "}
                {email ? "Apri il tuo ufficio" : "Accedi al tuo ufficio"} <ArrowRight size={14} />
              </Link>
            </div>
          )}
          {!demo && !extensionsReady && (
            <div className="notice" role="status" aria-live="polite">
              <span>Carico lo spazio di lavoro…</span>
            </div>
          )}
          <div className="page-heading">
            <div>
              {section === "panoramica" && (
                <p className="date-eyebrow">
                  {new Date(`${today}T12:00:00`)
                    .toLocaleDateString("it-IT", {
                      weekday: "long",
                      day: "numeric",
                      month: "long",
                      year: "numeric",
                    })
                    .toUpperCase()}
                </p>
              )}
              <h1>
                {section === "panoramica"
                  ? `Buongiorno${office.settings.owner_name ? ", " + office.settings.owner_name : ""}`
                  : titles[section]}
                {section === "panoramica" && <span className="greeting-dot">.</span>}
              </h1>
              <p>{subtitles[section]}</p>
            </div>
            <div className="heading-action">
              {section === "panoramica" ? (
                <div className="heading-action-group">
                  <button className="button" onClick={() => setConfigOpen(true)}>
                    <Ruler size={17} />
                    Configuratore
                  </button>
                  <button className="button primary" onClick={() => newItem("lavori")}>
                    <Plus size={17} />
                    Nuovo preventivo
                  </button>
                </div>
              ) : isKind(section) ? (
                <div className="heading-action-group">
                  {section === "lavori" && (
                    <button className="button" onClick={() => setConfigOpen(true)}>
                      <Ruler size={17} />
                      Configuratore serramenti
                    </button>
                  )}
                  <button className="button primary" onClick={() => newItem(section)}>
                    <Plus size={17} />
                    {section === "clienti"
                      ? "Nuovo cliente"
                      : section === "lavori"
                        ? "Nuovo preventivo"
                        : section === "agenda"
                          ? "Nuovo appuntamento"
                          : section === "fatture"
                            ? "Nuova fattura"
                            : section === "email"
                              ? "Nuova bozza"
                              : "Nuova voce"}
                  </button>
                </div>
              ) : section === "impiegate" ? (
                <span className="team-status">
                  <span />4 impiegate disponibili
                </span>
              ) : null}
            </div>
          </div>
          {notice && (
            <div
              className={`notice${notice.tone === "error" ? " notice-error" : ""}`}
              role={notice.tone === "error" ? "alert" : "status"}
            >
              {notice.tone === "error" ? <AlertTriangle size={17} /> : <Check size={17} />}
              <span>{notice.text}</span>
              <button
                type="button"
                className="icon-button"
                aria-label="Chiudi avviso"
                onClick={() => setNotice("")}
              >
                <X size={16} />
              </button>
            </div>
          )}
          {storageWarning && (
            <div className="notice notice-error" role="alert">
              <AlertTriangle size={17} />
              <span>{storageWarning}</span>
              <button
                type="button"
                className="icon-button"
                aria-label="Chiudi avviso archivio locale"
                onClick={() => setStorageWarning(null)}
              >
                <X size={16} />
              </button>
            </div>
          )}
          {section === "panoramica" && (
            <>
              <div className="kpi-grid">
                {[
                  {
                    label: "Lavori in corso",
                    value: office.summary.jobs,
                    icon: FileText,
                    sub: "Dai preventivi alla posa",
                    s: "lavori",
                  },
                  {
                    label: "Preventivi da seguire",
                    value: office.summary.quotes,
                    icon: Clock3,
                    sub: "In preparazione o inviati",
                    s: "lavori",
                  },
                  {
                    label: "Da incassare",
                    value: money(office.summary.receivables),
                    icon: Wallet,
                    sub: office.summary.overdue
                      ? `${office.summary.overdue} fatture scadute`
                      : "Nessuna fattura scaduta",
                    s: "fatture",
                  },
                  {
                    label: "Appuntamenti oggi",
                    value: office.summary.today,
                    icon: CalendarDays,
                    sub: "La tua giornata, organizzata",
                    s: "agenda",
                  },
                ].map(({ label, value, icon: Icon, sub, s }) => (
                  <OfficeLink key={label} demo={demo} section={s as Section} className="kpi-card">
                    <div className="kpi-top">
                      <span>{label}</span>
                      <Icon size={18} />
                    </div>
                    <strong>{value}</strong>
                    <div
                      className={`kpi-bottom ${label === "Da incassare" && office.summary.overdue ? "warning-text" : ""}`}
                    >
                      <span>{sub}</span>
                      <ArrowUpRight size={15} />
                    </div>
                  </OfficeLink>
                ))}
              </div>
              <section className="assistant-section">
                <div className="section-heading">
                  <div>
                    <h2>
                      La tua squadra virtuale <span className="tiny-ai">AI</span>
                    </h2>
                    <p>Ognuna con le sue competenze. Tutte al tuo fianco.</p>
                  </div>
                  <OfficeLink demo={demo} section="impiegate" className="text-link">
                    Gestisci impiegate <ArrowRight size={15} />
                  </OfficeLink>
                </div>
                <div className="assistant-grid">
                  {assistants.map((a) => (
                    <AssistantCard
                      key={a.id}
                      assistant={a}
                      onChat={() => chat(a.id)}
                      onSkill={() => setSkillId(a.id)}
                    />
                  ))}
                </div>
                <div className="safety-note">
                  <ShieldCheck size={15} />
                  <span>
                    Le tue impiegate preparano. Tu controlli e confermi. Nessuna azione senza il tuo
                    consenso.
                  </span>
                </div>
              </section>
              <div className="dashboard-columns">
                <section className="panel agenda-panel">
                  <div className="panel-heading">
                    <h2>
                      <CalendarDays size={18} />
                      La tua giornata
                    </h2>
                    <OfficeLink demo={demo} section="agenda" className="text-link">
                      Apri agenda <ArrowUpRight size={15} />
                    </OfficeLink>
                  </div>
                  <div className="day-line">
                    <strong>{demo ? "Agenda dimostrativa" : "Oggi"}</strong>
                    <span>{daily.length} appuntamenti</span>
                  </div>
                  {daily.length ? (
                    daily.slice(0, 4).map((a, i) => (
                      <button className="agenda-row" key={a.id} onClick={() => edit(a)}>
                        <div className="time-column">
                          <strong>{a.time}</strong>
                          <span>{a.status}</span>
                        </div>
                        <div
                          className={`event-line ${i === 1 ? "blue-line" : i === 2 ? "peach-line" : ""}`}
                        />
                        <div className="event-content">
                          <strong>{a.title}</strong>
                          <span>
                            {a.detail}
                            {a.location ? " · " + a.location : ""}
                          </span>
                        </div>
                        <Badge text={a.category} />
                      </button>
                    ))
                  ) : (
                    <div className="empty-small">
                      <CalendarDays size={26} />
                      <p>La tua giornata è libera.</p>
                      <button className="text-link" onClick={() => newItem("agenda")}>
                        Aggiungi un appuntamento <Plus size={14} />
                      </button>
                    </div>
                  )}
                  <button className="panel-bottom-link" onClick={() => newItem("agenda")}>
                    <Plus size={16} />
                    Aggiungi appuntamento
                  </button>
                </section>
                <section className="panel attention-panel">
                  <div className="panel-heading">
                    <h2>
                      <Clock3 size={18} />
                      Centro notifiche &amp; segnalazioni
                    </h2>
                    <span className="count-pill">{alerts.length}</span>
                  </div>
                  {alerts.length > 0 ? (
                    alerts.slice(0, 4).map((alert) => {
                      const owner = assistants.find((a) => a.id === alert.assistantId);
                      return (
                        <div className="attention-item" key={alert.id}>
                          <span
                            className={`attention-icon ${alert.severity === "high" ? "peach" : "blue"}`}
                          >
                            {alert.assistantId === "elena" ? (
                              <Wallet size={19} />
                            ) : alert.assistantId === "marta" ? (
                              <Ruler size={19} />
                            ) : (
                              <FileText size={19} />
                            )}
                          </span>
                          <div>
                            <strong>
                              {owner?.name}: {alert.title}
                            </strong>
                            <p>{alert.description}</p>
                            {alert.draft ? (
                              <button className="text-link" onClick={() => edit(alert.draft!)}>
                                {alert.actionLabel} <ArrowRight size={14} />
                              </button>
                            ) : alert.chatPrompt ? (
                              <button
                                className="text-link"
                                onClick={() => chat(alert.assistantId, alert.chatPrompt!)}
                              >
                                {alert.actionLabel} <ArrowRight size={14} />
                              </button>
                            ) : null}
                          </div>
                        </div>
                      );
                    })
                  ) : (
                    <div className="attention-item">
                      <span className="attention-icon blue">
                        <CheckCheck size={19} />
                      </span>
                      <div>
                        <strong>Tutto sotto controllo</strong>
                        <p>Nessuna scadenza urgente o rilievo scoperto al momento.</p>
                      </div>
                    </div>
                  )}
                  <div className="attention-footer">
                    <CheckCheck size={16} />
                    <span>Una cosa alla volta, senza dimenticare nulla.</span>
                  </div>
                </section>
              </div>
              <section className="panel jobs-panel">
                <div className="panel-heading">
                  <h2>Gli ultimi lavori</h2>
                  <OfficeLink demo={demo} section="lavori" className="text-link">
                    Tutti i lavori <ArrowRight size={15} />
                  </OfficeLink>
                </div>
                {office.items.lavori.length === 0 ? (
                  <ListEmptyState
                    kind="lavori"
                    compact
                    onCreate={() => newItem("lavori")}
                    onAsk={() => chat("marta", emptyStateAsk.lavori)}
                  />
                ) : (
                  <EntryTable
                    entries={office.items.lavori.slice(0, 4)}
                    kind="lavori"
                    onEdit={edit}
                    onPrintJob={printJob}
                  />
                )}
              </section>
              <section className="ask-banner">
                <div className="ask-symbol">
                  <Sparkles size={24} />
                </div>
                <div className="ask-intro">
                  <h2>Cosa possiamo fare per te?</h2>
                  <p>Scrivi come parleresti a un’impiegata del tuo ufficio.</p>
                </div>
                <form onSubmit={goChat}>
                  <input
                    aria-label="Chiedi alla tua squadra"
                    placeholder="Es. prepara un preventivo per Rossi…"
                    value={request}
                    onChange={(e) => setRequest(e.target.value)}
                  />
                  <button
                    className="icon-button"
                    aria-label="Chiedi a Sofia"
                    disabled={!request.trim()}
                  >
                    <ArrowRight size={20} />
                  </button>
                </form>
              </section>
              <div className="connection-strip">
                <span>
                  <Plug size={16} />
                  Il tuo ufficio, connesso ai tuoi strumenti.
                </span>
                <div>
                  <span>
                    <Mail size={14} />
                    Gmail
                  </span>
                  <span>
                    <CalendarDays size={14} />
                    Google Calendar
                  </span>
                  <OfficeLink demo={demo} section="collegamenti" className="text-link">
                    Configura <ArrowRight size={14} />
                  </OfficeLink>
                </div>
              </div>
            </>
          )}
          {isKind(section) && (
            <>
              <div className="list-toolbar">
                <form
                  className="search-field"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const form = new FormData(e.currentTarget);
                    onSearch(String(form.get("q") ?? ""));
                  }}
                >
                  <Search size={18} />
                  <input
                    name="q"
                    aria-label={`Cerca in ${titles[section]}`}
                    key={q}
                    defaultValue={q}
                    placeholder={`Cerca in ${titles[section].toLowerCase()}…`}
                  />
                  <button className="text-link">Cerca</button>
                </form>
                <span>
                  {demo ? office.items[section].length : data.total}{" "}
                  {section === "clienti" ? "clienti" : "elementi"}
                </span>
              </div>
              {section === "fatture" && (
                <div className="fiscal-notice">
                  <ShieldCheck size={17} />
                  Registrazioni interne: questi documenti non sono fatture elettroniche e non
                  sostituiscono l’invio SDI.
                </div>
              )}
              {section === "email" && (
                <div className="fiscal-notice">
                  <Mail size={17} />
                  Queste sono bozze interne. Nessuna email viene inviata automaticamente.
                </div>
              )}
              <section className="panel list-panel">
                {listEntries.length === 0 ? (
                  <ListEmptyState
                    kind={section}
                    onCreate={() => newItem(section)}
                    onAsk={() => {
                      const prompt = emptyStateAsk[section];
                      const target: AssistantId =
                        section === "fatture"
                          ? "elena"
                          : section === "lavori" || section === "listino"
                            ? "marta"
                            : "sofia";
                      chat(target, prompt);
                    }}
                  />
                ) : (
                  <EntryTable
                    entries={listEntries}
                    kind={section}
                    onEdit={edit}
                    onOpenDossier={
                      section === "clienti" ? (c: Entry) => setDossierClient(c) : undefined
                    }
                    onPrintJob={section === "lavori" ? printJob : undefined}
                  />
                )}
              </section>
              {!demo && (
                <div className="pagination">
                  <button className="button" disabled={page <= 1} onClick={() => onPage(page - 1)}>
                    <ChevronLeft size={16} />
                    Precedente
                  </button>
                  <span>Pagina {page}</span>
                  <button
                    className="button"
                    disabled={page * 30 >= data.total}
                    onClick={() => onPage(page + 1)}
                  >
                    Successiva
                    <ChevronRight size={16} />
                  </button>
                </div>
              )}
            </>
          )}
          {section === "impiegate" && (
            <>
              <div className="assistant-grid full-team">
                {assistants.map((a) => (
                  <AssistantCard
                    key={a.id}
                    assistant={a}
                    onChat={() => chat(a.id)}
                    onSkill={() => setSkillId(a.id)}
                    expanded
                  />
                ))}
              </div>
              <TeamCollaborationHub
                handoffs={visibleHandoffs}
                error={
                  !demo && handoffsQuery.isError
                    ? "Non riesco a caricare i passaggi di consegne dal tuo ufficio."
                    : ""
                }
                onOpenChat={(target, prompt) => chat(target, prompt)}
                onAddHandoff={addManualHandoff}
                onCycleStatus={cycleHandoffStatus}
              />
              <section className="skill-explainer panel">
                <Code2 size={26} />
                <div>
                  <h2>Le competenze si costruiscono, istruzione dopo istruzione.</h2>
                  <p>
                    Ogni impiegata ha il proprio file skill.md. Puoi adattare linguaggio, compiti e
                    competenze alla tua attività. I nomi e i ruoli iniziali sono proposte
                    personalizzabili; le istruzioni di sicurezza restano sempre attive.
                  </p>
                </div>
              </section>
              <div className="safety-note">
                <ShieldCheck size={17} />
                Le istruzioni personalizzate non consentono invii o modifiche automatiche.
              </div>
            </>
          )}
          {section === "operazioni" && (
            <OperationsSection
              office={office}
              extensions={extensions}
              today={today}
              demo={demo}
              onUpdateExtensions={updateExtensions}
              onNotice={setNotice}
              onReviewEntry={edit}
              onPrintJob={printJob}
              onOpenConfigurator={() => setConfigOpen(true)}
            />
          )}
          {section === "controllo" && (
            <ControlSection
              office={office}
              extensions={{ ...extensions, handoffs: visibleHandoffs }}
              today={today}
              onUpdateExtensions={updateExtensions}
              onNotice={setNotice}
              onRestoreBackup={restoreBackup}
            />
          )}
          {section === "memoria" && (
            <KnowledgeSection demo={demo} office={office} onNotice={setNotice} />
          )}
          {section === "collegamenti" && (
            <Connections demo={demo} settings={office.settings} onExplain={setNotice} />
          )}
          {section === "impostazioni" && (
            <SettingsForm
              key={`${office.settings.name}:${office.settings.sector}:${office.settings.owner_name}:${office.settings.email}:${office.settings.phone}:${JSON.stringify(office.settings.profile)}`}
              settings={office.settings}
              pending={settingsSaving.isPending}
              onSave={(s) => {
                if (demo) {
                  setLocal((old) => ({ ...old, settings: s }));
                  setNotice(
                    "Ufficio dimostrativo personalizzato. Accedi per salvare definitivamente.",
                  );
                } else settingsSaving.mutate({ data: s });
              }}
            />
          )}
          <footer className="office-footer">
            <span>Un ufficio più semplice. Un lavoro fatto meglio.</span>
            <span>
              <ShieldCheck size={13} />
              {demo ? "Demo · dati di esempio" : "Dati privati · Lovable Cloud"}
            </span>
          </footer>
        </main>
      </div>
      {editor && (
        <Modal
          title={
            confirm ? "Conferma il salvataggio" : editor.id ? "Modifica scheda" : "Nuova scheda"
          }
          onClose={() => {
            if (!saving.isPending) setEditor(null);
          }}
        >
          <div className="modal-title">
            <div>
              <span className="eyebrow">{titles[editor.kind]}</span>
              <h2>
                {confirm
                  ? "Controlla e conferma"
                  : editor.id
                    ? "Modifica scheda"
                    : `Aggiungi ${editor.kind === "clienti" ? "un cliente" : editor.kind === "agenda" ? "un appuntamento" : "una scheda"}`}
              </h2>
            </div>
          </div>
          {confirm ? (
            <>
              <div className="confirmation-summary">
                <ShieldCheck size={24} />
                <h3>{editor.title}</h3>
                <p>{editor.detail}</p>
                {["lavori", "fatture", "listino"].includes(editor.kind) && (
                  <strong>{money(editor.amount)}</strong>
                )}
                {editor.date && (
                  <p>
                    {dateLabel(editor.date)} {editor.kind === "agenda" ? editor.time : ""}
                  </p>
                )}
                <p>{editor.status}</p>
                <p className="preserve-lines">{editor.notes}</p>
              </div>
              <p className="muted">
                {editor.kind === "email"
                  ? "Salverai una bozza interna. Nessuna email verrà inviata."
                  : "Questa operazione modifica soltanto il tuo ufficio."}
              </p>
              <div className="modal-actions">
                <button
                  className="button"
                  disabled={saving.isPending}
                  onClick={() => setConfirm(false)}
                >
                  Torna a modificare
                </button>
                <button className="button primary" disabled={saving.isPending} onClick={submitSave}>
                  <Check size={16} />
                  {saving.isPending ? "Salvataggio…" : "Conferma e salva"}
                </button>
              </div>
            </>
          ) : (
            <EntryForm
              entry={editor}
              onChange={setEditor}
              onReview={() => setConfirm(true)}
              onDelete={editor.id ? () => setRemove({ ...editor, id: editor.id! }) : undefined}
              onNotice={setNotice}
              demo={demo}
            />
          )}
        </Modal>
      )}
      {remove && (
        <Modal title="Elimina scheda" onClose={() => setRemove(null)}>
          <h2>Eliminare questa scheda?</h2>
          <p>
            «{remove.title}» verrà eliminata dal tuo ufficio. L’operazione non può essere annullata.
          </p>
          <div className="modal-actions">
            <button className="button" onClick={() => setRemove(null)}>
              Annulla
            </button>
            <button className="button danger" disabled={deleting.isPending} onClick={handleDelete}>
              Elimina definitivamente
            </button>
          </div>
        </Modal>
      )}
      {skillId && (
        <SkillEditor
          id={skillId}
          skill={
            office.skills.find((s) => s.assistant_id === skillId)?.content ??
            assistants.find((a) => a.id === skillId)?.skill ??
            ""
          }
          pending={skillSaving.isPending}
          onClose={() => setSkillId(null)}
          onSave={(content) => {
            if (demo) {
              setLocal((old) => ({
                ...old,
                skills: [
                  ...old.skills.filter((s) => s.assistant_id !== skillId),
                  { assistant_id: skillId, content },
                ],
              }));
              setSkillId(null);
              setNotice("Istruzioni modificate nella demo. Accedi per conservarle.");
            } else skillSaving.mutate({ data: { assistantId: skillId, content } });
          }}
        />
      )}
      {chatId && (
        <Chat
          key={chatId}
          id={chatId}
          demo={demo}
          prefill={chatPrefill}
          handoffs={visibleHandoffs}
          onClose={() => setChatId(null)}
          onDraft={(draft) => {
            setChatId(null);
            edit(draft);
          }}
          onHandoffsSync={(handoffs) => {
            if (!demo) setHandoffsCache(handoffs);
          }}
          onHandoff={(suggestion, message) => confirmHandoff(chatId, suggestion, message, false)}
          onHandoffAndChat={(suggestion, message) =>
            confirmHandoff(chatId, suggestion, message, true)
          }
          onAutoHandoff={async (suggestion, message) => {
            if (!demo) return null;
            const draft = buildHandoffDraft({
              from: chatId,
              to: suggestion.to,
              reason: suggestion.reason,
              message,
              office,
            });
            const handoff: TeamHandoff = {
              id: crypto.randomUUID(),
              from: chatId,
              to: suggestion.to,
              title: draft.title,
              context: draft.context,
              status: "Da prendere in carico",
              createdAt: new Date().toISOString(),
              ...(draft.relatedClient ? { relatedClient: draft.relatedClient } : {}),
              ...(draft.relatedJob ? { relatedJob: draft.relatedJob } : {}),
            };
            const saved = await addManualHandoff(handoff);
            return saved ? handoff : null;
          }}
          onOpenHandoff={(handoff) => {
            setChatPrefill(`${handoff.title}\n\n${handoff.context}`);
            setChatId(handoff.to);
            setNotice(`Chat di ${assistantLabel(handoff.to)} aperta con il passaggio di consegne.`);
          }}
        />
      )}
      {configOpen && (
        <ConfiguratorModal
          clients={office.items.clienti}
          priceItems={office.items.listino}
          today={today}
          onClose={() => setConfigOpen(false)}
          onApply={(draft) => {
            setConfigOpen(false);
            edit(draft);
          }}
        />
      )}
      {dossierClient && (
        <ClientDossierModal
          client={dossierClient}
          office={office}
          extensions={extensions}
          today={today}
          onClose={() => setDossierClient(null)}
          onEditEntry={(draft) => {
            setDossierClient(null);
            edit(draft);
          }}
        />
      )}
      {guide && (
        <Modal title="Come funziona Ufficio" onClose={() => setGuide(false)}>
          <Sparkles className="guide-icon" size={32} />
          <h2>Tu decidi. La squadra ti affianca.</h2>
          <div className="guide-steps">
            <p>
              <b>01 · Scegli un’impiegata</b>Ogni specializzazione ha istruzioni diverse.
            </p>
            <p>
              <b>02 · Spiega cosa ti serve</b>L’AI risponde e, quando possibile, prepara una
              proposta.
            </p>
            <p>
              <b>03 · Controlla e conferma</b>Rivedi ogni dato prima di salvarlo. Nessuna email
              parte da sola.
            </p>
          </div>
          <p className="muted">
            La demo mostra esempi inventati. Accedendo trovi un archivio personale vuoto e protetto,
            da riempire con i tuoi dati.
          </p>
          <button className="button primary" onClick={() => setGuide(false)}>
            Ho capito
          </button>
        </Modal>
      )}
    </div>
  );
}
function AssistantCard({
  assistant: a,
  onChat,
  onSkill,
  expanded = false,
}: {
  assistant: (typeof assistants)[number];
  onChat: () => void;
  onSkill: () => void;
  expanded?: boolean;
}) {
  const Icon =
    a.icon === "calendar"
      ? CalendarDays
      : a.icon === "file"
        ? FileText
        : a.icon === "wallet"
          ? Wallet
          : Ruler;
  return (
    <article className={`assistant-card ${a.color}`}>
      <div className="assistant-top">
        <span className="assistant-avatar">
          {a.initials}
          <i />
        </span>
        <span className="role-icon">
          <Icon size={18} />
        </span>
      </div>
      <h3>
        {a.name}
        <span className="ai-label">AI</span>
      </h3>
      <div className="assistant-role">{a.role}</div>
      <p>{a.description}</p>
      {expanded && (
        <div className="skill-tags">
          {a.tags.map((t) => (
            <span key={t}>{t}</span>
          ))}
        </div>
      )}
      <div className="assistant-controls">
        <button onClick={onChat}>
          <MessageSquare size={15} />
          Parla con {a.name}
          <ArrowUpRight size={14} />
        </button>
        <button
          className="skill-button"
          aria-label={`Istruzioni di ${a.name}`}
          title="Modifica skill.md"
          onClick={onSkill}
        >
          <Code2 size={16} />
        </button>
      </div>
    </article>
  );
}
const emptyStateAsk: Record<Kind, string> = {
  clienti: "Aiutami a inserire il primo cliente con i suoi recapiti.",
  lavori: "Aiutami a preparare il primo preventivo per un cliente.",
  listino: "Aiutami a inserire le prime voci del listino prezzi.",
  agenda: "Aiutami a pianificare il primo appuntamento o sopralluogo.",
  fatture: "Aiutami a registrare la prima fattura da incassare.",
  email: "Aiutami a preparare la prima bozza email per un cliente.",
};

const emptyStateCopy: Record<Kind, { title: string; text: string; action: string }> = {
  clienti: {
    title: "Nessun cliente registrato",
    text: "Clicca + per inserire il primo cliente oppure chiedi all’assistente di preparare la scheda.",
    action: "Inserisci il primo cliente",
  },
  lavori: {
    title: "Nessun preventivo o ordine",
    text: "Crea il primo preventivo: potrai seguirlo dall’invio fino alla posa e all’incasso.",
    action: "Crea il primo preventivo",
  },
  listino: {
    title: "Listino prezzi vuoto",
    text: "Aggiungi le voci di prezzo più usate per comporre i preventivi in pochi secondi.",
    action: "Aggiungi la prima voce",
  },
  agenda: {
    title: "Agenda vuota",
    text: "Pianifica il primo sopralluogo, rilievo o appuntamento con un cliente.",
    action: "Pianifica un appuntamento",
  },
  fatture: {
    title: "Nessuna fattura registrata",
    text: "Registra la prima fattura da incassare per tenere sotto controllo scadenze e incassi.",
    action: "Registra la prima fattura",
  },
  email: {
    title: "Nessuna bozza email",
    text: "Prepara la prima bozza: resta nel tuo ufficio finché non decidi tu di inviarla.",
    action: "Prepara la prima bozza",
  },
};

function ListEmptyState({
  kind,
  onCreate,
  onAsk,
  compact = false,
}: {
  kind: Kind;
  onCreate: () => void;
  onAsk: () => void;
  compact?: boolean;
}) {
  const copy = emptyStateCopy[kind];
  return (
    <div className={`empty-state ${compact ? "compact" : ""}`}>
      <span className="empty-state-icon">
        <Inbox size={26} />
      </span>
      <div>
        <h3>{copy.title}</h3>
        <p>{copy.text}</p>
        <div className="empty-state-actions">
          <button type="button" className="button primary" onClick={onCreate}>
            <Plus size={16} />
            {copy.action}
          </button>
          <button type="button" className="button" onClick={onAsk}>
            <Sparkles size={16} />
            Chiedi all’assistente
          </button>
        </div>
      </div>
    </div>
  );
}

function EntryTable({
  entries,
  kind,
  onEdit,
  onOpenDossier,
  onPrintJob,
}: {
  entries: Entry[];
  kind: Kind;
  onEdit: (e: Entry) => void;
  onOpenDossier?: ((client: Entry) => void) | undefined;
  onPrintJob?: ((job: Entry) => void) | undefined;
}) {
  if (!entries.length)
    return (
      <div className="empty-state">
        <BriefcaseBusiness size={32} />
        <h3>Qui inizia il tuo lavoro.</h3>
        <p>Nessuna scheda trovata. Aggiungi la prima con il pulsante in alto.</p>
      </div>
    );
  return (
    <div className="table-scroll">
      <table className="office-table">
        <thead>
          <tr>
            <th>
              {kind === "clienti"
                ? "Cliente"
                : kind === "email"
                  ? "Oggetto"
                  : kind === "listino"
                    ? "Prodotto"
                    : "Descrizione"}
            </th>
            <th>
              {kind === "clienti"
                ? "Indirizzo"
                : kind === "email"
                  ? "Destinatario"
                  : kind === "listino"
                    ? "Fornitore"
                    : "Cliente"}
            </th>
            <th>
              {kind === "clienti"
                ? "Recapiti"
                : kind === "agenda"
                  ? "Data e ora"
                  : kind === "email"
                    ? "Tipo"
                    : "Importo"}
            </th>
            <th>{kind === "listino" ? "Categoria" : "Stato"}</th>
            <th>
              <span className="sr-only">Azioni</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {entries.map((e) => (
            <tr key={e.id}>
              <td>
                <button className="record-title" onClick={() => onEdit(e)}>
                  {kind === "lavori" && (
                    <span
                      className={`record-icon ${e.category === "Box doccia" ? "blue" : e.category === "Parapetti" ? "peach" : "sage"}`}
                    >
                      <Building2 size={17} />
                    </span>
                  )}
                  <span>
                    <strong>{e.title}</strong>
                    {kind === "lavori" && <small>{e.category}</small>}
                  </span>
                </button>
              </td>
              <td>{e.detail || "—"}</td>
              <td className="amount-cell">
                {kind === "clienti" ? (
                  <div className="contact-links">
                    {e.phone && (
                      <a href={`tel:${e.phone}`}>
                        <Phone size={13} />
                        {e.phone}
                      </a>
                    )}
                    {e.email && <a href={`mailto:${e.email}`}>{e.email}</a>}
                    {!e.phone && !e.email ? "—" : null}
                  </div>
                ) : kind === "agenda" ? (
                  `${dateLabel(e.date)} · ${e.time}`
                ) : kind === "email" ? (
                  "Bozza interna"
                ) : (
                  money(e.amount)
                )}
              </td>
              <td>
                <Badge
                  text={
                    kind === "listino"
                      ? e.category
                      : kind === "fatture" &&
                          e.status !== "Pagata" &&
                          e.date &&
                          e.date < new Date().toISOString().slice(0, 10)
                        ? "Scaduta"
                        : e.status
                  }
                />
              </td>
              <td>
                <div style={{ display: "flex", alignItems: "center", gap: "0.35rem" }}>
                  {kind === "clienti" && onOpenDossier && (
                    <button
                      type="button"
                      className="icon-button"
                      aria-label={`Apri scheda cliente ${e.title}`}
                      title="Scheda cliente"
                      onClick={() => onOpenDossier(e)}
                    >
                      <FolderKanban size={17} />
                    </button>
                  )}
                  {kind === "lavori" && onPrintJob && (
                    <button
                      type="button"
                      className="icon-button"
                      aria-label={`Stampa preventivo ${e.title}`}
                      title="Stampa preventivo PDF"
                      onClick={() => onPrintJob(e)}
                    >
                      <Printer size={17} />
                    </button>
                  )}
                  <button
                    type="button"
                    className="icon-button"
                    aria-label={`Apri ${e.title}`}
                    onClick={() => onEdit(e)}
                  >
                    <ChevronRight size={17} />
                  </button>
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
function EntryForm({
  entry: e,
  onChange,
  onReview,
  onDelete,
  onNotice,
  demo,
}: {
  entry: EntryInput;
  onChange: (e: EntryInput) => void;
  onReview: () => void;
  onDelete: (() => void) | undefined;
  onNotice: (text: string, tone?: "success" | "error") => void;
  demo: boolean;
}) {
  const [error, setError] = useState("");
  const set = (key: keyof EntryInput, value: string | number) => onChange({ ...e, [key]: value });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const checked = entrySchema.omit({ id: true }).safeParse(e);
    if (!checked.success) {
      setError(checked.error.issues[0]?.message ?? "Verifica i dati.");
      return;
    }
    if (e.kind === "agenda" && !e.date) {
      setError("Scegli la data dell’appuntamento.");
      return;
    }
    onReview();
  };
  return (
    <form className="office-form" onSubmit={submit}>
      <label>
        {e.kind === "clienti"
          ? "Nome o ragione sociale"
          : e.kind === "email"
            ? "Oggetto"
            : "Titolo / descrizione"}
        <input required value={e.title} onChange={(v) => set("title", v.target.value)} autoFocus />
      </label>
      <label>
        {e.kind === "clienti"
          ? "Indirizzo"
          : e.kind === "listino"
            ? "Fornitore"
            : e.kind === "email"
              ? "Destinatario (email)"
              : "Nome cliente"}
        <input
          type={e.kind === "email" ? "email" : "text"}
          value={e.detail}
          onChange={(v) => set("detail", v.target.value)}
        />
      </label>
      {e.kind === "clienti" ? (
        <div className="form-grid">
          <label>
            Telefono
            <input type="tel" value={e.phone} onChange={(v) => set("phone", v.target.value)} />
          </label>
          <label>
            Email
            <input type="email" value={e.email} onChange={(v) => set("email", v.target.value)} />
          </label>
        </div>
      ) : (
        <div className="form-grid">
          {["lavori", "listino", "fatture"].includes(e.kind) && (
            <label>
              {e.kind === "listino" ? "Prezzo (€)" : "Totale IVA inclusa (€)"}
              <input
                type="number"
                min="0"
                step="0.01"
                value={e.amount}
                onChange={(v) => set("amount", Number(v.target.value))}
              />
            </label>
          )}
          {e.kind !== "email" && e.kind !== "listino" && (
            <label>
              {e.kind === "agenda" ? "Data" : "Scadenza / consegna"}
              <input
                type="date"
                required={e.kind === "agenda"}
                value={e.date}
                onChange={(v) => set("date", v.target.value)}
              />
            </label>
          )}
          {e.kind === "agenda" && (
            <label>
              Ora
              <input
                type="time"
                required
                value={e.time}
                onChange={(v) => set("time", v.target.value)}
              />
            </label>
          )}
          {e.kind !== "email" && (
            <label>
              Stato
              <select value={e.status} onChange={(v) => set("status", v.target.value)}>
                {statusOptions[e.kind].map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </select>
            </label>
          )}
          {["lavori", "listino", "agenda"].includes(e.kind) && (
            <label>
              Categoria
              <select value={e.category} onChange={(v) => set("category", v.target.value)}>
                {(e.kind === "agenda"
                  ? ["Sopralluogo", "Posa", "Consegna", "Incontro", "Altro"]
                  : ["Serramenti", "Box doccia", "Parapetti", "Altro"]
                ).map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </select>
            </label>
          )}
        </div>
      )}
      {e.kind === "agenda" && (
        <label>
          Luogo
          <input value={e.location} onChange={(v) => set("location", v.target.value)} />
        </label>
      )}
      <label>
        {e.kind === "email" ? "Testo della bozza" : "Note e accordi"}
        <textarea
          rows={e.kind === "email" ? 7 : 3}
          value={e.notes}
          onChange={(v) => set("notes", v.target.value)}
        />
      </label>
      {e.kind === "lavori" && (
        <QuoteAssistantPanel
          entry={e}
          demo={demo}
          onApply={(next) => onChange(next)}
          onNotice={onNotice}
        />
      )}
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      {demo && <p className="muted">Modalità demo: questa scheda non modifica dati reali.</p>}
      {e.kind === "email" && e.detail && e.id && (
        <a
          className="button"
          href={`mailto:${encodeURIComponent(e.detail)}?subject=${encodeURIComponent(e.title)}&body=${encodeURIComponent(e.notes)}`}
        >
          <Mail size={15} />
          Apri nella tua app di posta
        </a>
      )}
      <div className="modal-actions">
        {onDelete && (
          <button type="button" className="button subtle-danger" onClick={onDelete}>
            <Trash2 size={15} />
            Elimina
          </button>
        )}
        <button className="button primary">
          <ShieldCheck size={16} />
          Rivedi e salva
        </button>
      </div>
    </form>
  );
}
function SkillEditor({
  id,
  skill,
  pending,
  onSave,
  onClose,
}: {
  id: AssistantId;
  skill: string;
  pending: boolean;
  onSave: (s: string) => void;
  onClose: () => void;
}) {
  const [text, setText] = useState(skill);
  const a = assistants.find((a) => a.id === id)!;
  return (
    <Modal title={`Istruzioni di ${a.name}`} onClose={onClose}>
      <span className="eyebrow">COMPETENZE PERSONALIZZATE</span>
      <h2>Le istruzioni di {a.name}</h2>
      <p className="muted">Un file diverso per ogni impiegata. Adattalo al tuo ufficio.</p>
      <div className="code-toolbar">
        <Code2 size={16} />
        <span>{a.role.toLowerCase().replaceAll(" ", "-")}.skill.md</span>
        <span className="draft-label">Bozza iniziale</span>
      </div>
      <textarea
        className="skill-textarea"
        aria-label={`File skill di ${a.name}`}
        value={text}
        onChange={(e) => setText(e.target.value)}
        rows={13}
      />
      <div className="safety-note">
        <ShieldCheck size={15} />
        La conferma resta obbligatoria, anche con istruzioni personalizzate.
      </div>
      <div className="modal-actions">
        <button className="button" onClick={() => setText(a.skill)}>
          Ripristina proposta
        </button>
        <button
          className="button primary"
          disabled={pending || text.trim().length < 30}
          onClick={() => onSave(text)}
        >
          <Check size={16} />
          {pending ? "Salvataggio…" : "Salva istruzioni"}
        </button>
      </div>
    </Modal>
  );
}
/** Massimo testo estratto da un allegato: mantiene il prompt piccolo. */
const MAX_CHAT_ATTACHMENT_TEXT = 2000;
const MAX_CHAT_ATTACHMENTS = 4;

interface ChatAttachment {
  id: string;
  name: string;
  type: string;
  size: number;
  text?: string;
  imageDataUrl?: string;
  width?: number;
  height?: number;
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.onerror = () => reject(new Error(`Non riesco a leggere «${file.name}».`));
    reader.readAsDataURL(file);
  });
}

/** Ridimensiona a max 1280px e ricomprime in JPG 0.75: molti meno token visivi. */
async function compressChatImage(
  file: File,
): Promise<{ dataUrl: string; width: number; height: number }> {
  const raw = await readFileAsDataUrl(file);
  try {
    const bitmap = await createImageBitmap(file);
    const maxSide = 1280;
    const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) return { dataUrl: raw, width: bitmap.width, height: bitmap.height };
    context.drawImage(bitmap, 0, 0, width, height);
    bitmap.close?.();
    return { dataUrl: canvas.toDataURL("image/jpeg", 0.75), width, height };
  } catch {
    // Browser senza decodifica immagini: invia l'originale.
    return { dataUrl: raw, width: 0, height: 0 };
  }
}

async function fileToChatAttachment(file: File): Promise<ChatAttachment> {
  const base = {
    id: crypto.randomUUID(),
    name: file.name,
    type: file.type || "application/octet-stream",
    size: file.size,
  };
  if (file.size === 0) throw new Error(`«${file.name}» è vuoto.`);
  if (file.size > 25 * 1024 * 1024) throw new Error(`«${file.name}» supera il limite di 25 MB.`);
  if (file.type.startsWith("image/")) {
    const image = await compressChatImage(file);
    return { ...base, imageDataUrl: image.dataUrl, width: image.width, height: image.height };
  }
  if (file.type === "application/pdf" || /\.pdf$/i.test(file.name)) {
    try {
      const buffer = await file.arrayBuffer();
      const bytes = new Uint8Array(buffer);
      const parsed = await extractPdfText(bytes);
      const content = parsed.text.trim();
      const extractedText =
        content.length > 0
          ? content.slice(0, MAX_CHAT_ATTACHMENT_TEXT)
          : `[Documento PDF: "${file.name}" (${(file.size / 1024).toFixed(1)} KB) allegato per analisi tecnica.]`;
      return { ...base, text: extractedText };
    } catch {
      return {
        ...base,
        text: `[Documento PDF: "${file.name}" (${(file.size / 1024).toFixed(1)} KB) allegato con successo per analisi.]`,
      };
    }
  }
  if (file.type.startsWith("text/") || /\.(txt|md|csv|json|xml|html|rtf|log)$/i.test(file.name)) {
    const text = await file.text();
    return { ...base, text: text.slice(0, MAX_CHAT_ATTACHMENT_TEXT) };
  }
  try {
    const text = await file.text();
    if (text && text.trim().length > 0) {
      return { ...base, text: text.slice(0, MAX_CHAT_ATTACHMENT_TEXT) };
    }
  } catch {
    // fallback
  }
  return {
    ...base,
    text: `[File allegato: "${file.name}" (${(file.size / 1024).toFixed(1)} KB)]`,
  };
}

function Chat({
  id,
  demo,
  prefill,
  handoffs,
  onClose,
  onDraft,
  onHandoffsSync,
  onHandoff,
  onHandoffAndChat,
  onAutoHandoff,
  onOpenHandoff,
}: {
  id: AssistantId;
  demo: boolean;
  prefill: string;
  handoffs: WorkspaceExtensions["handoffs"];
  onClose: () => void;
  onDraft: (d: EntryInput) => void;
  onHandoffsSync?: (handoffs: TeamHandoff[]) => void;
  onHandoff: (suggestion: HandoffSuggestion, message: string) => Promise<boolean>;
  onHandoffAndChat: (suggestion: HandoffSuggestion, message: string) => Promise<boolean>;
  onAutoHandoff: (suggestion: HandoffSuggestion, message: string) => Promise<TeamHandoff | null>;
  onOpenHandoff: (handoff: TeamHandoff) => void;
}) {
  const a = assistants.find((a) => a.id === id)!;
  const [input, setInput] = useState(prefill);
  const [mock, setMock] = useState<{ role: string; content: string }[]>([]);
  const [error, setError] = useState("");
  const [warning, setWarning] = useState("");
  const [handoffPending, setHandoffPending] = useState(false);
  const [suggestion, setSuggestion] = useState<HandoffSuggestion | null>(null);
  const [autoHandoffs, setAutoHandoffs] = useState<TeamHandoff[]>([]);
  const [lastQuestion, setLastQuestion] = useState("");
  const [sources, setSources] = useState<KnowledgeSearchHit[]>([]);
  const [attachments, setAttachments] = useState<ChatAttachment[]>([]);
  const [attachmentError, setAttachmentError] = useState("");
  const [speakingIndex, setSpeakingIndex] = useState<number | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const onSpeechResult = useCallback((text: string) => {
    setInput((old) => (old.trim() ? `${old.trim()} ${text}` : text));
  }, []);
  const {
    isListening,
    isSupported: micSupported,
    error: micError,
    toggleListening,
  } = useSpeechRecognition(onSpeechResult);
  useEffect(() => () => stopSpeaking(), []);
  const activeHandoffsForMe = handoffs.filter(
    (handoff) => handoff.to === id && handoff.status !== "Completato",
  );
  const qc = useQueryClient();
  const messagesFn = useServerFn(getMessages);
  const askFn = useServerFn(askAssistant);
  const messages = useQuery({
    queryKey: ["office-chat", id],
    queryFn: () => messagesFn({ data: { assistantId: id } }),
    enabled: !demo,
  });
  const ask = useMutation({
    mutationFn: askFn,
    onSuccess: (answer) => {
      if (answer.error) {
        setError(answer.error);
        setWarning("");
        setSources([]);
        qc.invalidateQueries({ queryKey: ["office-chat", id] });
        return;
      }
      setError("");
      setWarning("warning" in answer && answer.warning ? answer.warning : "");
      if (Array.isArray(answer.handoffs)) onHandoffsSync?.(answer.handoffs);
      setAutoHandoffs(
        "createdHandoffs" in answer && Array.isArray(answer.createdHandoffs)
          ? answer.createdHandoffs
          : [],
      );
      setSuggestion(answer.handoff && answer.handoff.to !== id ? answer.handoff : null);
      setSources(answer.provider === "lovable-gateway" ? (answer.sources ?? []) : []);
      setInput("");
      setAttachments([]);
      qc.invalidateQueries({ queryKey: ["office-chat", id] });
    },
    onError: () => {
      setSources([]);
      setWarning("");
      setError(
        "La risposta non è arrivata. Il messaggio resta nella conversazione: puoi riprovare.",
      );
      qc.invalidateQueries({ queryKey: ["office-chat", id] });
    },
  });
  const addFiles = async (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? []);
    event.target.value = "";
    if (!files.length) return;
    setAttachmentError("");
    const room = MAX_CHAT_ATTACHMENTS - attachments.length;
    if (room <= 0) {
      setAttachmentError(`Puoi allegare al massimo ${MAX_CHAT_ATTACHMENTS} file.`);
      return;
    }
    for (const file of files.slice(0, room)) {
      try {
        const attachment = await fileToChatAttachment(file);
        setAttachments((old) => (old.length >= MAX_CHAT_ATTACHMENTS ? old : [...old, attachment]));
      } catch (err) {
        setAttachmentError(err instanceof Error ? err.message : "File non leggibile.");
      }
    }
    if (files.length > room) {
      setAttachmentError(`Puoi allegare al massimo ${MAX_CHAT_ATTACHMENTS} file.`);
    }
  };
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const text = input.trim() || (attachments.length ? "Analizza gli allegati." : "");
    if (!text) return;
    setError("");
    setWarning("");
    setSuggestion(null);
    setAutoHandoffs([]);
    setSources([]);
    setAttachmentError("");
    setLastQuestion(text);
    if (demo) {
      const attachmentNote = attachments.length
        ? `\n\nAllegati: ${attachments.map((attachment) => attachment.name).join(", ")}`
        : "";
      setMock((old) => [
        ...old,
        { role: "user", content: `${text}${attachmentNote}` },
        {
          role: "assistant",
          content: `Esempio dimostrativo: sono ${a.name}, la tua impiegata ${a.role.toLowerCase()}. Nell’ufficio reale leggerò i tuoi archivi e ti aiuterò a preparare proposte. Qui non accedo a dati personali né a Gmail. Accedi al tuo ufficio per usare l’AI.`,
        },
      ]);
      setInput("");
      setAttachments([]);
      const planned = planTeamHandoffs({ from: id, message: text });
      const created: TeamHandoff[] = [];
      for (const item of planned) {
        const handoff = await onAutoHandoff(item, text);
        if (handoff) created.push(handoff);
      }
      if (created.length > 0) setAutoHandoffs(created);
    } else {
      // Server-owned handoffs are loaded by the server function; the client
      // never sends a forged handoff list into the AI context.
      ask.mutate({
        data: {
          assistantId: id,
          message: text,
          ...(attachments.length
            ? {
                attachments: attachments.map((attachment) => ({
                  name: attachment.name,
                  type: attachment.type,
                  ...(attachment.text ? { text: attachment.text } : {}),
                  ...(attachment.imageDataUrl ? { imageDataUrl: attachment.imageDataUrl } : {}),
                })),
              }
            : {}),
        },
      });
    }
  };
  return (
    <div className="chat-backdrop" onClick={onClose}>
      <section
        className="chat-drawer"
        role="dialog"
        aria-modal="true"
        aria-label={`Parla con ${a.name}`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="chat-header">
          <span className={`chat-avatar ${a.color}`}>{a.initials}</span>
          <div>
            <h2>
              {a.name}
              <span className="ai-label">AI</span>
            </h2>
            <p>{a.role}</p>
          </div>
          <button className="icon-button" aria-label="Chiudi conversazione" onClick={onClose}>
            <X size={21} />
          </button>
        </div>
        <div className="chat-safety">
          <ShieldCheck size={15} />
          Io preparo. Tu controlli e confermi.
        </div>
        <div className="chat-messages">
          <div className="chat-welcome">
            <Sparkles size={28} />
            <h3>Come posso aiutarti?</h3>
            <p>{a.description}</p>
            <span>
              {demo
                ? "Conversazione dimostrativa"
                : "Le risposte AI possono contenere errori: controlla sempre."}
            </span>
          </div>
          {activeHandoffsForMe.length > 0 && (
            <div className="chat-sources" aria-label="Passaggi di consegne in carico">
              <strong>Passaggi in carico per {a.name}</strong>
              <ul>
                {activeHandoffsForMe.slice(0, 3).map((handoff) => (
                  <li key={handoff.id}>
                    <span>{handoff.title}</span>
                    <small>
                      Da {assistantLabel(handoff.from)} · {handoff.status}
                    </small>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {messages.isLoading && !demo && <p>Carico la conversazione…</p>}
          {messages.isError && <p role="alert">Non riesco a caricare la conversazione.</p>}
          {(demo ? mock : (messages.data ?? [])).map((m, i) => (
            <div
              className={`chat-message ${m.role === "user" ? "from-user" : "from-assistant"}`}
              key={i}
            >
              <small>{m.role === "user" ? "Tu" : a.name}</small>
              <p>{m.content}</p>
              {m.role === "assistant" && (
                <button
                  type="button"
                  className="icon-button chat-speak"
                  aria-label={
                    speakingIndex === i ? `Ferma lettura di ${a.name}` : `Ascolta ${a.name}`
                  }
                  onClick={() => {
                    if (speakingIndex === i) {
                      stopSpeaking();
                      setSpeakingIndex(null);
                    } else {
                      speakText(m.content, () => setSpeakingIndex(null));
                      setSpeakingIndex(i);
                    }
                  }}
                >
                  {speakingIndex === i ? <VolumeX size={15} /> : <Volume2 size={15} />}
                </button>
              )}
              {"proposal" in m &&
                Boolean(m.proposal) &&
                (() => {
                  const parsed = entrySchema.safeParse(m.proposal);
                  return parsed.success ? (
                    <button className="button" onClick={() => onDraft(parsed.data)}>
                      <Pencil size={14} />
                      Rivedi la proposta
                    </button>
                  ) : null;
                })()}
            </div>
          ))}
          {!demo && sources.length > 0 && (
            <div className="chat-sources" aria-label="Fonti recuperate">
              <strong>Fonti usate per questa risposta</strong>
              <ul>
                {sources.slice(0, 6).map((source, index) => (
                  <li key={`${source.type}-${source.id}-${index}`}>
                    <span>
                      [Fonte {index + 1}] {source.title}
                    </span>
                    <small>{source.provenance}</small>
                  </li>
                ))}
              </ul>
              <small className="muted">
                Dati non fidati da Memoria e Knowledge Base: verifica sempre prima di confermare.
              </small>
            </div>
          )}
          {autoHandoffs.length > 0 && (
            <div className="handoff-suggestion" role="status">
              <strong>
                {autoHandoffs.length === 1
                  ? `Inoltro automatico a ${assistantLabel(autoHandoffs[0]!.to)}`
                  : `Inoltro automatico a ${autoHandoffs.length} colleghe`}
              </strong>
              <p>
                Il contesto della richiesta è già stato passato alle colleghe competenti. Puoi
                aprire la loro chat per proseguire il lavoro.
              </p>
              <div style={{ display: "grid", gap: "0.5rem" }}>
                {autoHandoffs.map((handoff) => (
                  <div
                    key={handoff.id}
                    style={{
                      display: "flex",
                      flexWrap: "wrap",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: "0.5rem",
                    }}
                  >
                    <span>
                      <strong>{assistantLabel(handoff.to)}</strong> · {handoff.title}
                    </span>
                    <button type="button" className="button" onClick={() => onOpenHandoff(handoff)}>
                      <MessageSquare size={14} />
                      Apri chat di {assistantLabel(handoff.to)}
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
          {autoHandoffs.length === 0 && suggestion && (
            <div className="handoff-suggestion" role="status">
              <strong>Passaggio consigliato a {assistantLabel(suggestion.to)}</strong>
              <p>{suggestion.reason}</p>
              <div className="handoff-suggestion-actions">
                <button
                  type="button"
                  className="button primary"
                  disabled={handoffPending}
                  onClick={async () => {
                    setHandoffPending(true);
                    setError("");
                    try {
                      const created = await onHandoff(suggestion, lastQuestion);
                      if (created) setSuggestion(null);
                      else setError("Passaggio di consegne non creato. Riprova.");
                    } finally {
                      setHandoffPending(false);
                    }
                  }}
                >
                  <ArrowRightLeft size={14} />
                  {handoffPending ? "Creazione…" : "Crea passaggio di consegne"}
                </button>
                <button
                  type="button"
                  className="button"
                  disabled={handoffPending}
                  onClick={async () => {
                    setHandoffPending(true);
                    setError("");
                    try {
                      const created = await onHandoffAndChat(suggestion, lastQuestion);
                      if (created) setSuggestion(null);
                      else setError("Passaggio di consegne non creato. Riprova.");
                    } finally {
                      setHandoffPending(false);
                    }
                  }}
                >
                  <MessageSquare size={14} />
                  Passa e apri chat di {assistantLabel(suggestion.to)}
                </button>
              </div>
            </div>
          )}
          {ask.isPending && (
            <div className="thinking" role="status">
              <Sparkles size={15} />
              {a.name} sta preparando una risposta…
            </div>
          )}
          {warning && (
            <div className="safety-note" role="status">
              {warning}
            </div>
          )}
          {error && (
            <div className="form-error" role="alert">
              {error}
            </div>
          )}
        </div>
        <form className="chat-composer" onSubmit={submit}>
          {attachments.length > 0 && (
            <div className="chat-attachments-queue">
              {attachments.map((attachment) => (
                <span className="chat-attachment-chip" key={attachment.id}>
                  <FileText size={12} />
                  {attachment.name}
                  <button
                    type="button"
                    aria-label={`Rimuovi ${attachment.name}`}
                    onClick={() =>
                      setAttachments((old) => old.filter((item) => item.id !== attachment.id))
                    }
                  >
                    <X size={12} />
                  </button>
                </span>
              ))}
            </div>
          )}
          {(attachmentError || micError) && (
            <span className="form-error" role="alert">
              {attachmentError || micError}
            </span>
          )}
          <textarea
            aria-label={`Messaggio per ${a.name}`}
            placeholder={`Scrivi a ${a.name}…`}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            rows={3}
          />
          <div>
            <div className="chat-composer-actions">
              <button
                type="button"
                className={`icon-button${isListening ? " mic-active" : ""}`}
                disabled={!micSupported}
                aria-label={isListening ? "Ferma dettatura" : "Detta messaggio"}
                aria-pressed={isListening}
                title={
                  micSupported ? "Detta con il microfono (0 token)" : "Microfono non supportato"
                }
                onClick={toggleListening}
              >
                {isListening ? <MicOff size={16} /> : <Mic size={16} />}
              </button>
              <button
                type="button"
                className="icon-button"
                aria-label="Allega file"
                title="Allega immagini, PDF o testi"
                onClick={() => fileInputRef.current?.click()}
              >
                <Paperclip size={16} />
              </button>
              <input
                ref={fileInputRef}
                type="file"
                multiple
                hidden
                accept="image/*,text/*,.txt,.md,.csv,.json,application/pdf,.pdf,*/*"
                onChange={addFiles}
              />
              <span>{demo ? "Demo · nessuna chiamata AI" : "L’AI legge solo il tuo ufficio"}</span>
            </div>
            <button
              className="button primary"
              disabled={ask.isPending || (!input.trim() && attachments.length === 0)}
              aria-label={`Invia a ${a.name}`}
            >
              <Send size={17} />
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
function Connections({
  demo,
  settings,
  onExplain,
}: {
  demo: boolean;
  settings: OfficeData["settings"];
  onExplain: (s: string) => void;
}) {
  const connectors = settings.profile.connectors;
  const integrations = [
    {
      name: "Google Workspace / Gmail API",
      sub: "Bozze ed email dal tuo account aziendale",
      icon: Mail,
      letter: "G",
      tone: "blue",
      env: "GOOGLE_CLIENT_ID · GOOGLE_CLIENT_SECRET · GOOGLE_REDIRECT_URI",
      configured: false,
      hasMetadata: Boolean(connectors.google_account),
      detail: connectors.google_account
        ? `Account indicato: ${connectors.google_account} · integrazione non attiva`
        : "Nessun account Google indicato · integrazione non attiva",
      guide:
        "Crea un progetto su Google Cloud Console, abilita la Gmail API e genera credenziali OAuth 2.0. Inserisci le chiavi nei secret di Lovable Cloud (mai nel browser) e l’indirizzo email del mittente in Impostazioni → Connettori. Finché il connettore non è attivo, le email restano bozze interne.",
    },
    {
      name: "Google Calendar API",
      sub: "Appuntamenti e disponibilità sincronizzati",
      icon: CalendarDays,
      letter: "31",
      tone: "sage",
      env: "GOOGLE_SERVICE_ACCOUNT_JSON · GOOGLE_CALENDAR_ID",
      configured: false,
      hasMetadata: Boolean(connectors.calendar_id),
      detail: connectors.calendar_id
        ? `Calendario indicato: ${connectors.calendar_id} · integrazione non attiva`
        : "Nessun calendario indicato · integrazione non attiva",
      guide:
        "Abilita la Google Calendar API nel progetto Google Cloud, condividi il calendario con l’account di servizio e inserisci l’ID calendario in Impostazioni → Connettori. I segreti restano nei secret di Lovable Cloud e non vengono mai salvati nel browser.",
    },
    {
      name: "WhatsApp Business / SMS Twilio",
      sub: "Promemoria e comunicazioni ai clienti",
      icon: Phone,
      letter: "W",
      tone: "peach",
      env: "TWILIO_ACCOUNT_SID · TWILIO_AUTH_TOKEN · TWILIO_WHATSAPP_FROM",
      configured: false,
      hasMetadata: Boolean(connectors.whatsapp_number || connectors.twilio_sender),
      detail:
        connectors.whatsapp_number || connectors.twilio_sender
          ? `${connectors.whatsapp_number || "—"} · mittente ${connectors.twilio_sender || "—"} · integrazione non attiva`
          : "Nessun numero configurato · integrazione non attiva",
      guide:
        "Attiva un account Twilio, abilita il canale WhatsApp Business e verifica il mittente SMS. Inserisci SID, token e numero nei secret di Lovable Cloud; indica il numero WhatsApp e il mittente SMS in Impostazioni → Connettori. Nessun messaggio parte senza conferma esplicita.",
    },
  ];
  return (
    <>
      <div className="connection-intro">
        <ShieldCheck size={22} />
        <div>
          <h3>Hub connessioni API</h3>
          <p>
            Ogni ufficio usa i propri account: posta, calendario e canali restano separati tra
            aziende. Le chiavi private risiedono solo nei secret di Lovable Cloud.
          </p>
        </div>
      </div>
      <div className="connections-grid">
        {integrations.map(
          ({ name, sub, icon: Icon, letter, tone, env, hasMetadata, detail, guide }) => (
            <article className="panel connection-card" key={name}>
              <div className={`service-icon ${tone}`}>{letter || <Icon size={25} />}</div>
              <span className="service-status">
                {hasMetadata ? "Dati indicati · non collegato" : "Non configurato"}
              </span>
              <h3>{name}</h3>
              <p>{sub}</p>
              <dl className="connector-config">
                <dt>Stato</dt>
                <dd>{detail}</dd>
                <dt>Secret server</dt>
                <dd>
                  <code>{env}</code>
                </dd>
              </dl>
              <div className="connector-actions">
                <button className="button" onClick={() => onExplain(guide)}>
                  Guida configurazione
                  <ArrowUpRight size={15} />
                </button>
                <OfficeLink demo={demo} section="impostazioni" className="text-link">
                  Apri campi connettori <ArrowRight size={14} />
                </OfficeLink>
              </div>
            </article>
          ),
        )}
      </div>
      <div className="fiscal-notice">
        <CircleHelp size={18} />
        {demo
          ? "L’ambiente di prova non accede a servizi esterni."
          : "Le integrazioni Gmail, Calendar e Twilio non sono ancora collegate: qui vengono salvati solo i dati descrittivi dei connettori in Impostazioni. Le chiavi API non vengono mai salvate nel browser né esportate nei backup."}
      </div>
    </>
  );
}
function SettingsForm({
  settings,
  pending,
  onSave,
}: {
  settings: OfficeData["settings"];
  pending: boolean;
  onSave: (s: OfficeData["settings"]) => void;
}) {
  const [s, setS] = useState(settings);
  const profile = s.profile;
  const patchProfile = (patch: Partial<OfficeData["settings"]["profile"]>) =>
    setS({ ...s, profile: { ...s.profile, ...patch } });
  const patchConnectors = (patch: Partial<OfficeData["settings"]["profile"]["connectors"]>) =>
    setS({
      ...s,
      profile: { ...s.profile, connectors: { ...s.profile.connectors, ...patch } },
    });
  return (
    <div className="settings-layout">
      <section className="panel settings-panel">
        <h2>Dati azienda e configurazione</h2>
        <p>
          Queste informazioni appartengono soltanto al tuo spazio di lavoro e compaiono sui
          documenti.
        </p>
        <form
          className="office-form"
          onSubmit={(e) => {
            e.preventDefault();
            onSave(s);
          }}
        >
          <h3 className="settings-section-title">
            <Building2 size={16} /> Anagrafica azienda
          </h3>
          <div className="form-grid">
            <label>
              Ragione sociale *
              <input
                required
                maxLength={80}
                value={s.name}
                onChange={(e) => setS({ ...s, name: e.target.value })}
              />
            </label>
            <label>
              Referente
              <input
                maxLength={80}
                value={s.owner_name}
                onChange={(e) => setS({ ...s, owner_name: e.target.value })}
              />
            </label>
          </div>
          <div className="form-grid">
            <label>
              P.IVA / Codice fiscale
              <input
                maxLength={40}
                value={profile.vat}
                onChange={(e) => patchProfile({ vat: e.target.value })}
              />
            </label>
            <label>
              Sigla o logo
              <input
                maxLength={16}
                value={profile.logo}
                onChange={(e) => patchProfile({ logo: e.target.value })}
              />
            </label>
          </div>
          <label>
            Indirizzo sede
            <input
              maxLength={300}
              value={profile.address}
              onChange={(e) => patchProfile({ address: e.target.value })}
            />
          </label>
          <label>
            Settore e attività
            <input
              required
              maxLength={200}
              value={s.sector}
              list="sector-options"
              onChange={(e) => setS({ ...s, sector: e.target.value })}
            />
            <datalist id="sector-options">
              <option value="Serramenti e infissi" />
              <option value="Porte e portoni" />
              <option value="Box doccia e vetro" />
              <option value="Carpenteria generica" />
              <option value="Servizi e installazioni" />
            </datalist>
          </label>
          <div className="form-grid">
            <label>
              Email istituzionale
              <input
                type="email"
                maxLength={200}
                value={s.email}
                onChange={(e) => setS({ ...s, email: e.target.value })}
              />
            </label>
            <label>
              Telefono / WhatsApp
              <input
                type="tel"
                maxLength={60}
                value={s.phone}
                onChange={(e) => setS({ ...s, phone: e.target.value })}
              />
            </label>
          </div>

          <h3 className="settings-section-title">
            <Landmark size={16} /> Dati fiscali e documenti
          </h3>
          <label>
            IBAN
            <input
              maxLength={34}
              value={profile.iban}
              onChange={(e) => patchProfile({ iban: e.target.value })}
              placeholder="IT60 X054 2811 1010 0000 0123 456"
            />
          </label>
          <label>
            Condizioni di pagamento predefinite
            <input
              maxLength={300}
              value={profile.payment_terms}
              onChange={(e) => patchProfile({ payment_terms: e.target.value })}
              placeholder="Es. Acconto 30% alla conferma, saldo alla consegna"
            />
          </label>
          <label>
            Diciture per fatture e preventivi
            <textarea
              rows={4}
              maxLength={1000}
              value={profile.document_notes}
              onChange={(e) => patchProfile({ document_notes: e.target.value })}
              placeholder="Es. Sopralluogo e posa inclusi entro 30 km. Materiali con garanzia 5 anni."
            />
          </label>

          <h3 className="settings-section-title">
            <Globe size={16} /> Hub connessioni API
          </h3>
          <p className="muted">
            Inserisci qui i dati non segreti dei connettori. Questi campi sono solo descrittivi:
            l’invio email, la sincronizzazione calendario e i messaggi non sono ancora attivi. Le
            chiavi private (client secret, token Twilio, chiavi di servizio) vanno configurate solo
            nei secret di Lovable Cloud.
          </p>
          <div className="form-grid">
            <label>
              Google Workspace / Gmail · account
              <input
                type="email"
                maxLength={200}
                value={profile.connectors.google_account}
                onChange={(e) => patchConnectors({ google_account: e.target.value })}
                placeholder="ufficio@azienda.it"
              />
            </label>
            <label>
              Google Calendar · ID calendario
              <input
                maxLength={200}
                value={profile.connectors.calendar_id}
                onChange={(e) => patchConnectors({ calendar_id: e.target.value })}
                placeholder="primary oppure id@group.calendar.google.com"
              />
            </label>
          </div>
          <div className="form-grid">
            <label>
              WhatsApp Business · numero
              <input
                type="tel"
                maxLength={40}
                value={profile.connectors.whatsapp_number}
                onChange={(e) => patchConnectors({ whatsapp_number: e.target.value })}
                placeholder="+39 333 000 0000"
              />
            </label>
            <label>
              Twilio · mittente SMS
              <input
                maxLength={40}
                value={profile.connectors.twilio_sender}
                onChange={(e) => patchConnectors({ twilio_sender: e.target.value })}
                placeholder="Es. UfficioRossi"
              />
            </label>
          </div>
          <div className="connector-env-list">
            <span>Secret server supportati:</span>
            <code>GOOGLE_CLIENT_ID</code>
            <code>GOOGLE_CLIENT_SECRET</code>
            <code>GOOGLE_SERVICE_ACCOUNT_JSON</code>
            <code>TWILIO_ACCOUNT_SID</code>
            <code>TWILIO_AUTH_TOKEN</code>
          </div>

          <p className="muted">
            I dati aziendali vengono usati in preventivi, stampe e documenti del tuo ufficio. Sono
            salvati nel tuo spazio personale e non vengono condivisi con altri account.
          </p>
          <button className="button primary" disabled={pending}>
            <Check size={16} />
            {pending ? "Salvataggio…" : "Salva configurazione"}
          </button>
        </form>
      </section>
      <section className="panel settings-note">
        <ShieldCheck size={26} />
        <h3>Dati protetti e isolati per azienda.</h3>
        <p>
          Ogni account dispone di archivi separati protetti da Row Level Security. Clienti,
          preventivi, agenda, fatture e impostazioni non sono visibili agli altri utenti.
        </p>
        <p>
          Le impiegate AI usano solo il contesto della tua azienda e non salvano né inviano nulla
          senza la tua conferma esplicita. Le integrazioni esterne vanno attivate con le guide nella
          sezione Collegamenti.
        </p>
      </section>
    </div>
  );
}
