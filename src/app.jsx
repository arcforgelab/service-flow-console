import React, { useEffect, useMemo, useState } from "react";
import {
  Link,
  Outlet,
  createRootRoute,
  createRoute,
  createRouter
} from "@tanstack/react-router";
import {
  useMutation,
  useQuery,
  useQueryClient
} from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Copy,
  Clapperboard,
  Globe,
  LayoutDashboard,
  Library,
  ListMusic,
  LoaderCircle,
  Megaphone,
  Pause,
  Play,
  RefreshCcw,
  Save,
  Settings,
  Square,
  TimerReset,
  Waves
} from "lucide-react";
import clsx from "clsx";
import i18n from "./i18n";

async function api(path, options = {}) {
  const response = await fetch(path, {
    method: options.method || "GET",
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      ...(options.headers || {})
    },
    body: options.body ? JSON.stringify(options.body) : undefined
  });
  const contentType = response.headers.get("content-type") || "";
  const payload = contentType.includes("application/json") ? await response.json() : await response.text();
  if (!response.ok) throw new Error(payload?.error || "Request failed");
  return payload;
}

const formatName = (item) => item?.id?.name || item?.name || "-";
const formatUuid = (item) => item?.id?.uuid || item?.uuid || "";
const draftKey = (uuid) => `service-flow:draft:${uuid}`;
const getDraft = (uuid) => (uuid ? localStorage.getItem(draftKey(uuid)) || "" : "");
const setDraft = (uuid, value) => uuid && localStorage.setItem(draftKey(uuid), value);
const removeDraft = (uuid) => uuid && localStorage.removeItem(draftKey(uuid));

function flattenPlaylistTree(nodes, depth = 0, result = []) {
  for (const node of nodes || []) {
    result.push({ uuid: formatUuid(node), name: formatName(node), type: node?.field_type || node?.type || "playlist", depth });
    if (Array.isArray(node?.children)) flattenPlaylistTree(node.children, depth + 1, result);
  }
  return result;
}

function flattenPresentationGroups(presentation) {
  const lines = [];
  for (const group of presentation?.groups || []) {
    lines.push(`[${group.name || "Group"}]`);
    for (const slide of group.slides || []) {
      if (slide.text) lines.push(slide.text);
      lines.push("");
    }
    lines.push("");
  }
  return lines.join("\n").trim();
}

function useDashboardQuery() {
  return useQuery({
    queryKey: ["dashboard"],
    queryFn: () => api("/api/dashboard"),
    refetchInterval: (query) => query.state.data?.config?.refreshMs ?? 1500
  });
}

const useCatalogQuery = () => useQuery({ queryKey: ["catalog"], queryFn: () => api("/api/catalog") });
const usePlaylistQuery = (id) => useQuery({ queryKey: ["playlist", id], queryFn: () => api(`/api/playlist?id=${encodeURIComponent(id)}`), enabled: Boolean(id) });
const useLibraryQuery = (id) => useQuery({ queryKey: ["library", id], queryFn: () => api(`/api/library?id=${encodeURIComponent(id)}`), enabled: Boolean(id) });
const usePresentationQuery = (uuid) => useQuery({ queryKey: ["presentation", uuid], queryFn: () => api(`/api/presentation?uuid=${encodeURIComponent(uuid)}`), enabled: Boolean(uuid) });
const useTimersQuery = () => useQuery({ queryKey: ["timers"], queryFn: () => api("/api/timers"), refetchInterval: 1000 });
const useOperatorQuery = () => useQuery({ queryKey: ["operator"], queryFn: () => api("/api/operator"), refetchInterval: 1500 });
const useConfigQuery = () => useQuery({ queryKey: ["config"], queryFn: () => api("/api/config") });
const useCapabilitiesQuery = () => useQuery({ queryKey: ["capabilities"], queryFn: () => api("/api/capabilities") });

function IconActionButton({ icon: Icon, title, onClick }) {
  return (
    <button className="icon-button" type="button" title={title} aria-label={title} onClick={onClick}>
      <Icon size={16} />
    </button>
  );
}

function LoadingState() {
  return <div className="feedback-card"><LoaderCircle className="spin" size={18} /></div>;
}

function ErrorState({ error }) {
  return <div className="feedback-card error">{error}</div>;
}

function StageMessageForm({ initialValue, onShow, onClear }) {
  const [value, setValue] = useState(initialValue);
  useEffect(() => setValue(initialValue), [initialValue]);
  return (
    <>
      <textarea rows={6} value={value} onChange={(event) => setValue(event.target.value)} />
      <div className="icon-actions">
        <IconActionButton icon={Megaphone} title="Show message" onClick={() => onShow(value)} />
        <IconActionButton icon={Square} title="Clear message" onClick={onClear} />
      </div>
    </>
  );
}

function LookSelector({ looks, current, onApply }) {
  const [selected, setSelected] = useState(current?.id?.uuid || "");
  useEffect(() => setSelected(current?.id?.uuid || ""), [current?.id?.uuid]);
  return (
    <>
      <select value={selected} onChange={(event) => setSelected(event.target.value)}>
        {looks.map((look) => <option key={formatUuid(look)} value={formatUuid(look)}>{formatName(look)}</option>)}
      </select>
      <div className="icon-actions"><IconActionButton icon={Check} title="Apply look" onClick={() => onApply(selected)} /></div>
    </>
  );
}

function SurfaceBlock({ title, content, highlight = false }) {
  return <div className={clsx("surface", highlight && "surface-highlight")}><p className="card-overline">{title}</p><pre>{content}</pre></div>;
}

function SlideRenderBlock({ title, src, alt, fallback, highlight = false }) {
  return (
    <div className={clsx("surface", "render-surface", highlight && "surface-highlight")}>
      <p className="card-overline">{title}</p>
      {src ? <img className="render-image" src={src} alt={alt} /> : <div className="empty-state compact">{fallback}</div>}
    </div>
  );
}

function TimerCompactList({ timers, emptyText }) {
  if (!timers.length) return <div className="empty-state">{emptyText}</div>;
  return (
    <div className="timer-list">
      {timers.map((timer) => (
        <div key={timer.id.uuid} className="timer-row">
          <div><strong>{timer.id.name}</strong><p>{timer.current_state || "-"}</p></div>
          <span className="timer-time">{timer.current_time || "-"}</span>
        </div>
      ))}
    </div>
  );
}

function LyricsEditor({ presentation }) {
  const { t } = useTranslation();
  const uuid = formatUuid(presentation);
  const sourceText = flattenPresentationGroups(presentation);
  const [draft, setDraftValue] = useState("");

  useEffect(() => {
    if (uuid) setDraftValue(getDraft(uuid) || sourceText);
  }, [uuid, sourceText]);

  if (!presentation) return <div className="empty-state">{t("selectPresentation")}</div>;

  return (
    <div className="lyrics-layout">
      <div className="panel-header">
        <div><p className="card-overline">{t("lyrics")}</p><h3>{presentation.id?.name}</h3></div>
        <span className="status-pill warning">{t("readOnlyApi")}</span>
      </div>
      <p className="helper-text">{t("localDraftNote")}</p>
      <div className="chip-row">{(presentation.groups || []).map((group) => <span key={group.uuid} className="chip inactive">{group.name}</span>)}</div>
      <div className="split-grid">
        <div className="surface"><p className="card-overline">{t("sourceLyrics")}</p><pre>{sourceText || t("noData")}</pre></div>
        <div className="surface"><p className="card-overline">{t("localDraft")}</p><textarea value={draft} onChange={(event) => setDraftValue(event.target.value)} rows={22} /></div>
      </div>
      <div className="icon-actions">
        <IconActionButton icon={Save} title="Save draft" onClick={() => setDraft(uuid, draft)} />
        <IconActionButton icon={TimerReset} title="Reset draft" onClick={() => { setDraftValue(sourceText); setDraft(uuid, sourceText); }} />
        <IconActionButton icon={Square} title="Clear draft" onClick={() => { removeDraft(uuid); setDraftValue(sourceText); }} />
        <IconActionButton icon={Copy} title="Copy draft" onClick={() => navigator.clipboard.writeText(draft)} />
      </div>
    </div>
  );
}

function DashboardPage() {
  const { t } = useTranslation();
  const { data, isLoading, error } = useDashboardQuery();
  const queryClient = useQueryClient();
  const actionMutation = useMutation({
    mutationFn: ({ action, value }) => api("/api/action", { method: "POST", body: { action, value } }),
    onSuccess: () => queryClient.invalidateQueries()
  });

  if (isLoading) return <LoadingState />;
  if (error) return <ErrorState error={error.message} />;

  const dashboard = data.data;
  const versionText = dashboard.version?.host_description || dashboard.version?.api_version || "-";
  const liveSlide = dashboard.slideIndex?.presentation || dashboard.slideIndex?.presentation_index;
  const slidePreviewUrl = liveSlide?.presentation_id?.uuid ? `/api/preview/current-slide?quality=100&ts=${encodeURIComponent(data.fetchedAt)}` : "";
  const nextSlidePreviewUrl = liveSlide?.presentation_id?.uuid ? `/api/preview/next-slide?quality=100&ts=${encodeURIComponent(data.fetchedAt)}` : "";
  const renderFallback =
    dashboard.layers?.media && !dashboard.layers?.slide
      ? t("noPreviewMediaOnly")
      : t("noPreview");

  return (
    <div className="page-grid">
      <div className="stats-row">
        <StatCard label={t("currentItem")} value={dashboard.playlist?.name || "-"} hint={`#${dashboard.playlist?.index ?? "-"}`} />
        <StatCard label={t("currentPresentation")} value={dashboard.presentation?.presentation?.id?.name || "-"} hint={versionText} />
        <StatCard label={t("currentLook")} value={formatName(dashboard.look)} hint={dashboard.look?.id?.uuid || "-"} />
        <StatCard label={t("stageMessage")} value={dashboard.stageMessage || "-"} hint={new Date(data.fetchedAt).toLocaleTimeString()} />
      </div>
      <section className="panel panel-span-7">
        <div className="panel-header">
          <div><p className="card-overline">{t("currentAndNext")}</p><h3>{t("currentSlidePreview")}</h3></div>
          <div className="icon-actions">
            <IconActionButton icon={ArrowLeft} title="Previous" onClick={() => actionMutation.mutate({ action: "previous" })} />
            <IconActionButton icon={ArrowRight} title="Next" onClick={() => actionMutation.mutate({ action: "next" })} />
          </div>
        </div>
        <div className="split-grid">
          <SlideRenderBlock title="Current" src={slidePreviewUrl} alt="Current slide render" fallback={renderFallback} highlight />
          <SlideRenderBlock title="Next" src={nextSlidePreviewUrl} alt="Next slide render" fallback={renderFallback} />
        </div>
      </section>
      <section className="panel panel-span-5">
        <div className="panel-header"><div><p className="card-overline">{t("currentSlidePreview")}</p><h3>{t("currentSlidePreview")}</h3></div></div>
        {slidePreviewUrl ? <img className="preview-image" src={slidePreviewUrl} alt={t("currentSlidePreview")} /> : <div className="empty-state">{t("noPreview")}</div>}
        <p className="helper-text">{t("currentSlidePreviewHint")}</p>
      </section>
      <section className="panel panel-span-4"><div className="panel-header"><div><p className="card-overline">{t("stageMessage")}</p><h3>{t("stageMessage")}</h3></div></div><StageMessageForm initialValue={dashboard.stageMessage || ""} onShow={(value) => actionMutation.mutate({ action: "showStageMessage", value })} onClear={() => actionMutation.mutate({ action: "clearStageMessage" })} /></section>
      <section className="panel panel-span-4">
        <div className="panel-header"><div><p className="card-overline">{t("layers")}</p><h3>{t("layers")}</h3></div></div>
        <div className="chip-row">
          {Object.entries(dashboard.layers || {}).map(([name, active]) => (
            <button
              key={name}
              type="button"
              className={clsx("chip", "chip-button", active ? "active" : "inactive")}
              title={`Clear ${name}`}
              onClick={() => actionMutation.mutate({ action: "clearLayer", value: name })}
            >
              {t(`layer_${name}`)}
            </button>
          ))}
        </div>
      </section>
      <section className="panel panel-span-4"><div className="panel-header"><div><p className="card-overline">{t("looks")}</p><h3>{t("looks")}</h3></div></div><LookSelector looks={dashboard.looks || []} current={dashboard.look} onApply={(value) => actionMutation.mutate({ action: "setLook", value })} /></section>
      <section className="panel panel-span-12"><div className="panel-header"><div><p className="card-overline">{t("timers")}</p><h3>{t("configuredTimers")}</h3></div></div><TimerCompactList timers={dashboard.timersCombined || []} emptyText={t("noTimers")} /></section>
    </div>
  );
}

function PlaylistsPage() {
  const { t } = useTranslation();
  const { data, isLoading, error } = useCatalogQuery();
  const [selectedPlaylistId, setSelectedPlaylistId] = useState("");
  const [selectedPresentationId, setSelectedPresentationId] = useState("");
  const flattened = useMemo(() => flattenPlaylistTree(data?.playlists || []), [data]);
  useEffect(() => { if (!selectedPlaylistId && flattened.length) setSelectedPlaylistId(flattened.find((item) => item.type === "playlist")?.uuid || flattened[0].uuid); }, [flattened, selectedPlaylistId]);
  const playlist = usePlaylistQuery(selectedPlaylistId);
  const presentation = usePresentationQuery(selectedPresentationId);
  if (isLoading) return <LoadingState />;
  if (error) return <ErrorState error={error.message} />;
  return (
    <div className="page-grid">
      <section className="panel panel-span-3"><div className="panel-header"><div><p className="card-overline">{t("serviceSections")}</p><h3>{t("playlists")}</h3></div></div><div className="stack-list">{flattened.map((item) => <button key={item.uuid} type="button" className={clsx("list-item", item.uuid === selectedPlaylistId && "selected")} onClick={() => { setSelectedPlaylistId(item.uuid); setSelectedPresentationId(""); }}><span style={{ paddingLeft: `${item.depth * 12}px` }}>{item.name}</span><small>{item.type}</small></button>)}</div></section>
      <section className="panel panel-span-4"><div className="panel-header"><div><p className="card-overline">{t("playlistItems")}</p><h3>{playlist.data?.playlist?.id?.name || t("selectPlaylist")}</h3></div></div><div className="stack-list">{(playlist.data?.playlist?.items || []).map((item) => <button key={formatUuid(item)} type="button" className={clsx("list-item", formatUuid(item) === selectedPresentationId && "selected")} onClick={() => item.type === "presentation" && setSelectedPresentationId(formatUuid(item))}><span>{formatName(item)}</span><small>{item.type}</small></button>)}</div></section>
      <section className="panel panel-span-5"><LyricsEditor presentation={presentation.data?.presentation} /></section>
    </div>
  );
}

function LibrariesPage() {
  const { t } = useTranslation();
  const { data, isLoading, error } = useCatalogQuery();
  const [selectedLibraryId, setSelectedLibraryId] = useState("");
  const [selectedPresentationId, setSelectedPresentationId] = useState("");
  useEffect(() => { if (!selectedLibraryId && data?.libraries?.length) setSelectedLibraryId(formatUuid(data.libraries[0])); }, [data, selectedLibraryId]);
  const library = useLibraryQuery(selectedLibraryId);
  const presentation = usePresentationQuery(selectedPresentationId);
  if (isLoading) return <LoadingState />;
  if (error) return <ErrorState error={error.message} />;
  return (
    <div className="page-grid">
      <section className="panel panel-span-3"><div className="panel-header"><div><p className="card-overline">{t("libraries")}</p><h3>{t("libraries")}</h3></div></div><div className="stack-list">{(data?.libraries || []).map((item) => <button key={formatUuid(item)} type="button" className={clsx("list-item", formatUuid(item) === selectedLibraryId && "selected")} onClick={() => { setSelectedLibraryId(formatUuid(item)); setSelectedPresentationId(""); }}><span>{formatName(item)}</span><small>{formatUuid(item)}</small></button>)}</div></section>
      <section className="panel panel-span-4"><div className="panel-header"><div><p className="card-overline">{t("libraryItems")}</p><h3>{selectedLibraryId || t("selectLibrary")}</h3></div></div><div className="stack-list">{(library.data?.library?.items || []).map((item) => <button key={formatUuid(item)} type="button" className={clsx("list-item", formatUuid(item) === selectedPresentationId && "selected")} onClick={() => setSelectedPresentationId(formatUuid(item))}><span>{formatName(item)}</span><small>{formatUuid(item)}</small></button>)}</div></section>
      <section className="panel panel-span-5"><LyricsEditor presentation={presentation.data?.presentation} /></section>
    </div>
  );
}

function TimersPage() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const timers = useTimersQuery();
  const mutation = useMutation({
    mutationFn: ({ operation, timerId }) => api("/api/timers/action", { method: "POST", body: { operation, timerId } }),
    onSuccess: () => queryClient.invalidateQueries()
  });
  if (timers.isLoading) return <LoadingState />;
  if (timers.error) return <ErrorState error={timers.error.message} />;
  return (
    <div className="page-grid">
      <section className="panel panel-span-12">
        <div className="panel-header">
          <div><p className="card-overline">{t("timers")}</p><h3>{t("configuredTimers")}</h3></div>
          <div className="icon-actions">
            <IconActionButton icon={Play} title="Start all" onClick={() => mutation.mutate({ operation: "start" })} />
            <IconActionButton icon={Pause} title="Stop all" onClick={() => mutation.mutate({ operation: "stop" })} />
            <IconActionButton icon={TimerReset} title="Reset all" onClick={() => mutation.mutate({ operation: "reset" })} />
          </div>
        </div>
        <div className="timer-grid">
          {(timers.data?.timers || []).map((timer) => (
            <div key={timer.id.uuid} className="timer-card">
              <div className="timer-card-head"><div><p className="card-overline">{timer.current_state || "-"}</p><h3>{timer.id.name}</h3></div><span className="timer-time">{timer.current_time || "-"}</span></div>
              <div className="timer-meta">{timer.countdown && <span>{`countdown ${timer.countdown.duration}s`}</span>}{timer.count_down_to_time && <span>count to time</span>}{timer.elapsed && <span>elapsed</span>}</div>
              <div className="icon-actions">
                <IconActionButton icon={Play} title="Start" onClick={() => mutation.mutate({ operation: "start", timerId: timer.id.uuid })} />
                <IconActionButton icon={Pause} title="Stop" onClick={() => mutation.mutate({ operation: "stop", timerId: timer.id.uuid })} />
                <IconActionButton icon={TimerReset} title="Reset" onClick={() => mutation.mutate({ operation: "reset", timerId: timer.id.uuid })} />
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

function OperatorPage() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const operator = useOperatorQuery();
  const mutation = useMutation({
    mutationFn: ({ action, value }) => api("/api/action", { method: "POST", body: { action, value } }),
    onSuccess: () => queryClient.invalidateQueries()
  });

  if (operator.isLoading) return <LoadingState />;
  if (operator.error) return <ErrorState error={operator.error.message} />;

  const data = operator.data?.data || {};
  const announcement = data.announcementActive?.announcement;
  const announcementIndex = data.announcementIndex?.announcement_index;
  const announcementTitle = announcement?.id?.name || t("noAnnouncement");

  return (
    <div className="page-grid">
      <section className="panel panel-span-12">
        <div className="panel-header">
          <div>
            <p className="card-overline">{t("announcements")}</p>
            <h3>{announcementTitle}</h3>
          </div>
          <div className="icon-actions">
            <IconActionButton icon={ArrowLeft} title="Announcement previous" onClick={() => mutation.mutate({ action: "announcementPrevious" })} />
            <IconActionButton icon={ArrowRight} title="Announcement next" onClick={() => mutation.mutate({ action: "announcementNext" })} />
            <IconActionButton icon={Play} title="Announcement play" onClick={() => mutation.mutate({ action: "announcementTimeline", value: "play" })} />
            <IconActionButton icon={Pause} title="Announcement pause" onClick={() => mutation.mutate({ action: "announcementTimeline", value: "pause" })} />
            <IconActionButton icon={TimerReset} title="Announcement rewind" onClick={() => mutation.mutate({ action: "announcementTimeline", value: "rewind" })} />
          </div>
        </div>
        <div className="stats-row compact-stats">
          <StatCard label={t("activeAnnouncement")} value={announcementTitle} hint={announcementIndex ? `#${announcementIndex.index}` : "-"} />
          <StatCard label={t("announcements")} value={announcement?.groups?.length ?? 0} hint="groups" />
          <StatCard label={t("timers")} value={data.announcementTimeline?.is_running ? t("active") : t("inactive")} hint={`${data.announcementTimeline?.current_time ?? "-"}`} />
          <StatCard label={t("notes")} value={operator.data?.errors && Object.keys(operator.data.errors).length ? "API warnings" : "OK"} hint={new Date(operator.data.fetchedAt).toLocaleTimeString()} />
        </div>
      </section>

      <section className="panel panel-span-4">
        <div className="panel-header"><div><p className="card-overline">{t("messages")}</p><h3>{t("messages")}</h3></div></div>
        <div className="stack-list">
          {(data.messages || []).length ? (data.messages || []).map((item) => (
            <div key={formatUuid(item)} className="list-item action-row">
              <div><span>{formatName(item)}</span><small>{item.is_active ? t("active") : t("inactive")}</small></div>
              <div className="icon-actions">
                <IconActionButton icon={Megaphone} title="Trigger message" onClick={() => mutation.mutate({ action: "triggerMessage", value: formatUuid(item) })} />
                <IconActionButton icon={Square} title="Clear message" onClick={() => mutation.mutate({ action: "clearMessage", value: formatUuid(item) })} />
              </div>
            </div>
          )) : <div className="empty-state compact">{t("noMessages")}</div>}
        </div>
      </section>

      <section className="panel panel-span-4">
        <div className="panel-header"><div><p className="card-overline">{t("props")}</p><h3>{t("props")}</h3></div></div>
        <div className="stack-list">
          {(data.props || []).length ? (data.props || []).map((item) => (
            <div key={formatUuid(item)} className="list-item action-row">
              <div><span>{formatName(item)}</span><small>{item.is_active ? t("active") : t("inactive")}</small></div>
              <div className="icon-actions">
                <IconActionButton icon={Clapperboard} title="Trigger prop" onClick={() => mutation.mutate({ action: "triggerProp", value: formatUuid(item) })} />
                <IconActionButton icon={Square} title="Clear prop" onClick={() => mutation.mutate({ action: "clearProp", value: formatUuid(item) })} />
              </div>
            </div>
          )) : <div className="empty-state compact">{t("noProps")}</div>}
        </div>
      </section>

      <section className="panel panel-span-4">
        <div className="panel-header"><div><p className="card-overline">{t("clearGroups")}</p><h3>{t("clearGroups")}</h3></div></div>
        <div className="stack-list">
          {(data.clearGroups || []).length ? (data.clearGroups || []).map((item) => (
            <div key={formatUuid(item)} className="list-item action-row">
              <div><span>{formatName(item)}</span><small>{(item.layers || []).join(", ")}</small></div>
              <div className="icon-actions">
                <IconActionButton icon={Square} title="Trigger clear group" onClick={() => mutation.mutate({ action: "triggerClearGroup", value: formatUuid(item) })} />
              </div>
            </div>
          )) : <div className="empty-state compact">{t("noClearGroups")}</div>}
        </div>
      </section>
    </div>
  );
}

function SettingsPage() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const config = useConfigQuery();
  const [form, setForm] = useState({ baseUrl: "", accessToken: "", refreshMs: 1500 });
  useEffect(() => { if (config.data) setForm({ baseUrl: config.data.baseUrl || "", accessToken: "", refreshMs: config.data.refreshMs || 1500 }); }, [config.data]);
  const mutation = useMutation({
    mutationFn: (payload) => api("/api/config", { method: "PUT", body: payload }),
    onSuccess: () => queryClient.invalidateQueries()
  });
  return (
    <div className="page-grid">
      <section className="panel panel-span-7">
        <div className="panel-header"><div><p className="card-overline">{t("connection")}</p><h3>{t("settings")}</h3></div></div>
        <div className="form-grid">
          <label><span>{t("baseUrl")}</span><input value={form.baseUrl} onChange={(e) => setForm({ ...form, baseUrl: e.target.value })} /></label>
          <label><span>{t("bearerToken")}</span><input type="password" value={form.accessToken} onChange={(e) => setForm({ ...form, accessToken: e.target.value })} /></label>
          <label><span>{t("refreshMs")}</span><input type="number" value={form.refreshMs} onChange={(e) => setForm({ ...form, refreshMs: Number(e.target.value) })} /></label>
          <div className="form-actions"><button type="button" className="primary-button" onClick={() => mutation.mutate(form)}>{t("save")}</button></div>
        </div>
      </section>
      <section className="panel panel-span-5"><div className="panel-header"><div><p className="card-overline">{t("notes")}</p><h3>{t("apiTitle")}</h3></div></div><ul className="notes-list"><li>{t("localDraftNote")}</li><li>{t("previewNote")}</li></ul></section>
    </div>
  );
}

function ApiPage() {
  const { t } = useTranslation();
  const capabilities = useCapabilitiesQuery();
  if (capabilities.isLoading) return <LoadingState />;
  if (capabilities.error) return <ErrorState error={capabilities.error.message} />;
  const info = capabilities.data.capabilities;

  const rows = [
    ...info.safeReadMethods.map((item) => ({
      key: `${item.method}:${item.path}`,
      method: `${item.method} ${item.path}`,
      description: translateApiNote(item.note),
      status: t("statusVerified"),
      statusTone: "ok"
    })),
    ...info.writeMethodsVerifiedButNotAutoExecuted.map((item) => ({
      key: `${item.method}:${item.path}`,
      method: `${item.method} ${item.path}`,
      description: translateApiNote(item.note),
      status: t("statusCode"),
      statusTone: "code"
    })),
    ...info.unsupportedForDirectLyricsEditing.map((item, index) => ({
      key: `limit:${index}`,
      method: "-",
      description: translateApiLimit(item),
      status: t("statusLimited"),
      statusTone: "danger"
    })),
    {
      key: "preview-note",
      method: "preview/current-slide",
      description: translateApiLimit(info.previewNote),
      status: t("statusCode"),
      statusTone: "code"
    }
  ];

  return (
    <div className="page-grid">
      <section className="panel panel-span-12">
        <div className="panel-header">
          <div>
            <p className="card-overline">{t("apiCheck")}</p>
            <h3>{t("apiTitle")}</h3>
          </div>
        </div>
        <div className="api-table">
          <div className="api-table-head">
            <span>{t("method")}</span>
            <span>{t("description")}</span>
            <span>{t("status")}</span>
          </div>
          {rows.map((row) => (
            <div key={row.key} className="api-table-row">
              <code>{row.method}</code>
              <span>{row.description}</span>
              <span className={clsx("status-badge", row.statusTone)}>{row.status}</span>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

function translateApiNote(note) {
  const map = {
    "Server version": "Версия сервера ProPresenter.",
    "Current playlist item": "Текущий элемент плейлиста. У тебя может отвечать 404 и это не считается критичной ошибкой.",
    "Current presentation details": "Детали текущей активной презентации.",
    "Current slide index": "Индекс текущего активного слайда.",
    "Current and next slide text": "Текст текущего и следующего слайда.",
    "Configured timers": "Список всех настроенных таймеров.",
    "Current timer values": "Текущее состояние и время таймеров.",
    "Current look": "Текущий активный look.",
    "Layer status": "Состояние слоев ProPresenter.",
    "Macros list": "Список доступных макросов.",
    "Looks list": "Список доступных looks.",
    "Playlist tree": "Дерево плейлистов и групп.",
    "Playlist items": "Элементы выбранного плейлиста.",
    "Libraries list": "Список библиотек.",
    "Library items": "Элементы выбранной библиотеки.",
    "Presentation groups and slide text": "Группы, куплеты и текст слайдов презентации.",
    "Cue thumbnail preview": "Render/thumbnail отдельного cue или слайда.",
    "Next slide trigger in current spec": "Переход на следующий слайд. Метод подтвержден по текущей спецификации.",
    "Previous slide trigger in current spec": "Переход на предыдущий слайд. Метод подтвержден по текущей спецификации.",
    "Show stage message": "Показать сообщение на сцену.",
    "Clear stage message": "Очистить сообщение на сцене.",
    "Clear layer": "Очистить выбранный слой.",
    "Trigger macro": "Запустить выбранный макрос.",
    "Set current look": "Применить текущий look.",
    "Timer start/stop/reset": "Управление отдельным таймером: старт, стоп, сброс.",
    "All timers start/stop/reset": "Управление всеми таймерами сразу."
  };
  return map[note] || note;
}

function translateApiLimit(text) {
  const map = {
    "The current spec exposes GET /v1/presentation/{uuid} for reading slide text.":
      "Текущая спека позволяет читать текст слайдов через GET /v1/presentation/{uuid}.",
    "The current spec does not expose PUT or PATCH for writing presentation lyrics back to ProPresenter.":
      "Текущая спека не дает PUT/PATCH endpoint для записи текста песни обратно в ProPresenter.",
    "This console therefore supports local draft editing only, not write-back to song content.":
      "Поэтому в консоли доступен только локальный draft-редактор, без записи обратно в контент песни.",
    "Current slide preview uses the presentation thumbnail endpoint. It represents the live slide render and may include slide text, not just the raw background asset.":
      "Превью строится через thumbnail endpoint и показывает live render слайда, а не обязательно чистый фон без текста."
  };
  return map[text] || text;
}

function StatCard({ label, value, hint }) {
  return (
    <article className="stat-card">
      <p className="card-overline">{label}</p>
      <h3 title={value}>{value}</h3>
      <p className="card-hint" title={hint}>{hint}</p>
    </article>
  );
}

function LanguageSwitcher() {
  const current = i18n.language;
  return <button className="icon-button" type="button" title="Switch language" onClick={() => i18n.changeLanguage(current === "ru" ? "en" : "ru")}><Globe size={16} /></button>;
}

function RefreshButton() {
  const queryClient = useQueryClient();
  const { t } = useTranslation();
  return <button className="icon-button" type="button" title={t("refresh")} onClick={() => queryClient.invalidateQueries()}><RefreshCcw size={16} /></button>;
}

function AppShell() {
  const { t } = useTranslation();
  const dashboard = useDashboardQuery();
  const data = dashboard.data;
  const errorEntries = Object.entries(data?.errors || {});
  const criticalErrors = errorEntries.filter(([, value]) => value?.critical !== false);
  const statusLabel = dashboard.isError ? t("offline") : criticalErrors.length ? t("partialOffline") : t("connected");
  const routes = [
    { to: "/", label: t("dashboard"), title: t("liveControl"), icon: LayoutDashboard },
    { to: "/operator", label: t("operator"), title: t("operatorTitle"), icon: Clapperboard },
    { to: "/playlists", label: t("playlists"), title: t("playlistBrowser"), icon: ListMusic },
    { to: "/libraries", label: t("libraries"), title: t("libraryBrowser"), icon: Library },
    { to: "/timers", label: t("timers"), title: t("timersTitle"), icon: Waves },
    { to: "/settings", label: t("settings"), title: t("settingsTitle"), icon: Settings },
    { to: "/api", label: t("apiCheck"), title: t("apiTitle"), icon: Check }
  ];
  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand"><div className="brand-mark">SF</div><div><div className="brand-overline">ProPresenter</div><h1>{t("appTitle")}</h1></div></div>
        <nav className="nav">{routes.map(({ to, label, icon: Icon }) => <Link key={to} to={to} className="nav-link" activeProps={{ className: "nav-link active" }}><Icon size={18} /><span>{label}</span></Link>)}</nav>
        <div className="sidebar-footer">
          <div className="status-card">
            <span className={clsx("status-pill", !dashboard.isError && !criticalErrors.length ? "online" : "warning")}>{statusLabel}</span>
            <p>{dashboard.isError ? dashboard.error.message : data?.config?.baseUrl || "..."}</p>
          </div>
        </div>
      </aside>
      <section className="main-area">
        <header className="topbar"><div><p className="eyebrow">{t("appTitle")}</p><h2>{routes.find((item) => window.location.pathname === item.to)?.title || t("liveControl")}</h2></div><div className="topbar-actions"><LanguageSwitcher /><RefreshButton /></div></header>
        <Outlet />
      </section>
    </div>
  );
}

const rootRoute = createRootRoute({ component: AppShell });
const indexRoute = createRoute({ getParentRoute: () => rootRoute, path: "/", component: DashboardPage });
const operatorRoute = createRoute({ getParentRoute: () => rootRoute, path: "/operator", component: OperatorPage });
const playlistsRoute = createRoute({ getParentRoute: () => rootRoute, path: "/playlists", component: PlaylistsPage });
const librariesRoute = createRoute({ getParentRoute: () => rootRoute, path: "/libraries", component: LibrariesPage });
const timersRoute = createRoute({ getParentRoute: () => rootRoute, path: "/timers", component: TimersPage });
const settingsRoute = createRoute({ getParentRoute: () => rootRoute, path: "/settings", component: SettingsPage });
const apiRoute = createRoute({ getParentRoute: () => rootRoute, path: "/api", component: ApiPage });

export const router = createRouter({
  routeTree: rootRoute.addChildren([indexRoute, operatorRoute, playlistsRoute, librariesRoute, timersRoute, settingsRoute, apiRoute])
});
