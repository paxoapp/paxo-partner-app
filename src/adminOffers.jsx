import { useCallback, useEffect, useRef, useState } from "react";
import { rpc, sb } from "./supabase";

// Admin "Offers" tab: limited-time venue offers (database already live: venue_offers, venue_offer_packages,
// admin_create_venue_offer, admin_end_venue_offer). This screen only reads those tables and calls the two admin RPCs.
// It never touches pricing. Server error messages are shown exactly as the server sends them.

const inputCls = "border border-slate-300 rounded px-3 py-2 text-sm w-full bg-white";
const pill = (active) =>
  `text-sm px-3 py-1.5 rounded border ${active ? "bg-slate-900 text-white border-slate-900" : "border-slate-300 text-slate-600"}`;

const DURATIONS = [2, 6, 12, 24];
const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
const MIN_CUSTOM_MS = 15 * 60 * 1000;
const MAX_CUSTOM_MS = 72 * 60 * 60 * 1000;

// "05 Dec 2026, 02:47 AM IST"
export function fmtISTFull(iso) {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  }).formatToParts(d);
  const get = (t) => parts.find((p) => p.type === t)?.value || "";
  return `${get("day")} ${get("month")} ${get("year")}, ${get("hour")}:${get("minute")} ${get("dayPeriod").toUpperCase()} IST`;
}

// "ends in 1h 59m"
export function countdownText(endsAtIso, nowMs) {
  const ms = new Date(endsAtIso).getTime() - nowMs;
  if (ms <= 0) return "ended just now";
  const totalMin = Math.floor(ms / 60000);
  if (totalMin < 1) return "ends in less than 1m";
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  return `ends in ${h > 0 ? `${h}h ` : ""}${m}m`;
}

// "2026-12-05T02:47" in IST wall-clock time, for the date-time picker's min / max.
const istInputValue = (ms) => new Date(ms + IST_OFFSET_MS).toISOString().slice(0, 16);
// The picker value is IST wall-clock time.
const istInputToDate = (v) => (v ? new Date(`${v}:00+05:30`) : null);

const rs = (n) => {
  const v = Math.round(Number(n) * 100) / 100;
  return `Rs. ${Number.isInteger(v) ? v : v.toFixed(2)}`;
};

// ---- presentational pieces ----

export function ActiveOffersView({ offers, nowMs, onEnd, endingId, confirmId, setConfirmId, error }) {
  const [open, setOpen] = useState({});
  return (
    <div className="flex flex-col gap-3" data-testid="active-offers">
      {offers.map((o) => {
        const pkgs = (o.venue_offer_packages || []).map((x) => x.venue_packages?.name || "—");
        return (
          <div key={o.id} className="bg-white border border-slate-200 rounded-xl p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="font-medium">{o.venues?.name || "—"}{o.venues?.city ? <span className="text-slate-400 font-normal"> · {o.venues.city}</span> : null}</p>
                <p className="text-sm mt-0.5"><span className="font-semibold">{o.percent}% off</span></p>
              </div>
              <div className="text-right">
                <p className="text-sm font-medium">{fmtISTFull(o.ends_at)}</p>
                <p className="text-xs text-emerald-700" data-testid="countdown">{countdownText(o.ends_at, nowMs)}</p>
              </div>
            </div>
            <div className="mt-2 text-sm">
              <button type="button" onClick={() => setOpen({ ...open, [o.id]: !open[o.id] })} className="text-sky-700 underline underline-offset-2">
                {pkgs.length} package{pkgs.length === 1 ? "" : "s"} {open[o.id] ? "▲" : "▼"}
              </button>
              {open[o.id] && (
                <ul className="list-disc ml-5 mt-1 text-slate-600">
                  {pkgs.map((n, i) => <li key={i}>{n}</li>)}
                </ul>
              )}
            </div>
            <p className="text-sm text-slate-600 mt-2"><span className="text-xs text-slate-400">Agreement note: </span>{o.agreement_note}</p>
            <p className="text-xs text-slate-400 mt-1">Started {fmtISTFull(o.starts_at)}</p>
            {confirmId === o.id ? (
              <div className="mt-3 border border-rose-200 bg-rose-50 rounded-lg p-3">
                <p className="text-sm text-rose-900">End this offer now? Customers will see normal prices straight away.</p>
                <div className="flex gap-2 mt-2">
                  <button type="button" disabled={endingId === o.id} onClick={() => onEnd(o)} className="bg-rose-600 text-white text-sm px-3 py-1.5 rounded-lg disabled:opacity-50">
                    {endingId === o.id ? "Ending…" : "Yes, end it"}
                  </button>
                  <button type="button" disabled={endingId === o.id} onClick={() => setConfirmId(null)} className="text-sm text-slate-500 px-2">Cancel</button>
                </div>
              </div>
            ) : (
              <div className="mt-3">
                <button type="button" onClick={() => setConfirmId(o.id)} className="border border-rose-300 text-rose-700 text-sm px-4 py-1.5 rounded-lg">End offer now</button>
              </div>
            )}
          </div>
        );
      })}
      {error && <p className="text-sm text-rose-600">{error}</p>}
      {offers.length === 0 && <p className="text-slate-400 text-sm">No offers are running right now.</p>}
    </div>
  );
}

export function EndedOffersView({ offers }) {
  return (
    <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto" data-testid="ended-offers">
      <table className="w-full text-sm">
        <thead>
          <tr className="text-left text-xs text-slate-400 border-b border-slate-200">
            <th className="px-4 py-2 font-medium">Venue</th>
            <th className="px-4 py-2 font-medium">Offer</th>
            <th className="px-4 py-2 font-medium">Started</th>
            <th className="px-4 py-2 font-medium">Ended</th>
          </tr>
        </thead>
        <tbody>
          {offers.map((o) => (
            <tr key={o.id} className="border-b border-slate-100 last:border-0">
              <td className="px-4 py-2.5">{o.venues?.name || "—"}</td>
              <td className="px-4 py-2.5">{o.percent}%</td>
              <td className="px-4 py-2.5">{fmtISTFull(o.starts_at)}</td>
              <td className="px-4 py-2.5">
                {fmtISTFull(o.ends_at)}
                {o.ended_early_at && <span className="ml-2 text-xs px-2 py-0.5 rounded-full bg-amber-100 text-amber-900">ended early</span>}
              </td>
            </tr>
          ))}
          {offers.length === 0 && <tr><td colSpan={4} className="px-4 py-6 text-slate-400">No ended offers yet.</td></tr>}
        </tbody>
      </table>
    </div>
  );
}

// ---- new offer form ----

export function NewOfferForm({ venues, token, onCreated }) {
  const [venueId, setVenueId] = useState("");
  const [pkgs, setPkgs] = useState([]);
  const [pkgState, setPkgState] = useState("idle"); // idle | loading | ready | error
  const [picked, setPicked] = useState({});
  const [percent, setPercent] = useState("");
  const [duration, setDuration] = useState(null); // 2 | 6 | 12 | 24 | "custom"
  const [customEnd, setCustomEnd] = useState("");
  const [agreed, setAgreed] = useState(false);
  const [note, setNote] = useState("");
  const [step, setStep] = useState("edit"); // edit | confirm
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const savingRef = useRef(false);
  const loadSeq = useRef(0);

  const venue = venues.find((v) => v.id === venueId) || null;

  useEffect(() => {
    setPkgs([]);
    setPicked({});
    if (!venueId) {
      setPkgState("idle");
      return;
    }
    const seq = ++loadSeq.current;
    setPkgState("loading");
    sb(`/rest/v1/venue_packages?venue_id=eq.${venueId}&is_published=eq.true&admin_hold=eq.false&select=id,name,price_per_head,discount_percent&order=name.asc`, { token })
      .then((rows) => {
        if (seq !== loadSeq.current) return;
        const list = rows || [];
        setPkgs(list);
        setPicked(Object.fromEntries(list.map((p) => [p.id, true])));
        setPkgState("ready");
      })
      .catch((e) => {
        if (seq !== loadSeq.current) return;
        console.error(e);
        setPkgState("error");
      });
  }, [venueId, token]);

  const pct = percent === "" ? NaN : Number(percent);
  const pctOk = Number.isInteger(pct) && pct >= 5 && pct <= 50;
  const chosen = pkgs.filter((p) => picked[p.id]);
  const customDate = duration === "custom" ? istInputToDate(customEnd) : null;

  // Returns an error message for the custom end time, or "". Checked again at confirm time, because time has moved on.
  function customProblem() {
    if (!customDate || Number.isNaN(customDate.getTime())) return "Choose the end date and time.";
    const diff = customDate.getTime() - Date.now();
    if (diff < MIN_CUSTOM_MS) return "The end time must be at least 15 minutes from now.";
    if (diff > MAX_CUSTOM_MS) return "The end time can be at most 72 hours from now.";
    return "";
  }

  const endLabel =
    duration === "custom"
      ? customDate && !Number.isNaN(customDate.getTime()) ? fmtISTFull(customDate.toISOString()) : "—"
      : duration ? `${duration} hours from the moment you confirm` : "—";

  const problem = !venueId
    ? "Choose a venue."
    : chosen.length === 0
      ? "Tick at least one package."
      : !pctOk
        ? "Enter a whole-number percent from 5 to 50."
        : !duration
          ? "Choose how long the offer runs."
          : duration === "custom" && customProblem()
            ? customProblem()
            : !agreed
              ? "Confirm that the venue has agreed."
              : !note.trim()
                ? "Add a note about how the venue agreed."
                : "";

  function review(e) {
    e.preventDefault();
    setError("");
    setMessage("");
    if (problem) {
      setError(problem);
      return;
    }
    setStep("confirm");
  }

  async function submit() {
    if (savingRef.current) return;
    if (duration === "custom" && customProblem()) {
      setError(customProblem());
      setStep("edit");
      return;
    }
    savingRef.current = true;
    setSaving(true);
    setError("");
    setMessage("");
    try {
      const args = {
        p_venue_id: venueId,
        p_package_ids: chosen.map((p) => p.id),
        p_percent: pct,
        p_venue_agreed: true,
        p_note: note.trim(),
      };
      if (duration === "custom") args.p_ends_at = customDate.toISOString();
      else args.p_duration_hours = duration;
      await rpc(token, "admin_create_venue_offer", args);
      setMessage(`Offer started: ${pct}% off at ${venue?.name || "the venue"}.`);
      setVenueId("");
      setPercent("");
      setDuration(null);
      setCustomEnd("");
      setAgreed(false);
      setNote("");
      setStep("edit");
      onCreated();
    } catch (e) {
      setError(e.message);
      setStep("edit");
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  const nowMs = Date.now();

  if (step === "confirm") {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-5 max-w-lg flex flex-col gap-3" data-testid="offer-confirm">
        <p className="font-semibold">Start this offer?</p>
        <dl className="text-sm grid grid-cols-[110px_1fr] gap-y-1.5">
          <dt className="text-slate-400">Venue</dt><dd className="font-medium">{venue?.name}{venue?.city ? ` · ${venue.city}` : ""}</dd>
          <dt className="text-slate-400">Packages</dt><dd className="font-medium">{chosen.length} package{chosen.length === 1 ? "" : "s"}</dd>
          <dt className="text-slate-400">Offer</dt><dd className="font-medium">{pct}% off</dd>
          <dt className="text-slate-400">Ends</dt><dd className="font-medium">{endLabel}</dd>
          <dt className="text-slate-400">Note</dt><dd>{note.trim()}</dd>
        </dl>
        {error && <p className="text-sm text-rose-600">{error}</p>}
        <div className="flex gap-2">
          <button type="button" disabled={saving} onClick={submit} className="bg-slate-900 text-white text-sm font-medium rounded-lg px-4 py-2 disabled:opacity-50">
            {saving ? "Starting…" : "Confirm and start offer"}
          </button>
          <button type="button" disabled={saving} onClick={() => setStep("edit")} className="text-sm text-slate-500 px-2">Back</button>
        </div>
      </div>
    );
  }

  return (
    <form className="bg-white border border-slate-200 rounded-xl p-5 max-w-2xl flex flex-col gap-4" data-testid="offer-form" onSubmit={review}>
      <div>
        <label className="text-sm font-medium block mb-1">Venue</label>
        <select className={inputCls} value={venueId} onChange={(e) => setVenueId(e.target.value)}>
          <option value="">Choose a venue…</option>
          {venues.map((v) => <option key={v.id} value={v.id}>{v.name}{v.city ? ` — ${v.city}` : ""}</option>)}
        </select>
        <p className="text-xs text-slate-400 mt-1">Only approved, active, live venues are listed.</p>
      </div>

      {venueId && (
        <div>
          <div className="flex items-center justify-between mb-1">
            <label className="text-sm font-medium">Packages</label>
            {pkgState === "ready" && pkgs.length > 0 && (
              <span className="text-xs">
                <button type="button" onClick={() => setPicked(Object.fromEntries(pkgs.map((p) => [p.id, true])))} className="text-sky-700 underline underline-offset-2">Select all</button>
                <span className="text-slate-300"> · </span>
                <button type="button" onClick={() => setPicked({})} className="text-sky-700 underline underline-offset-2">Clear</button>
              </span>
            )}
          </div>
          {pkgState === "loading" && <p className="text-sm text-slate-400">Loading packages…</p>}
          {pkgState === "error" && <p className="text-sm text-rose-600">Couldn't load this venue's packages. Choose the venue again to retry.</p>}
          {pkgState === "ready" && pkgs.length === 0 && <p className="text-sm text-slate-400">This venue has no published package without a hold, so it can't take an offer.</p>}
          <div className="flex flex-col gap-2">
            {pkgs.map((p) => {
              const saved = Number(p.discount_percent) || 0;
              const price = Number(p.price_per_head);
              const showPreview = picked[p.id] && pctOk;
              return (
                <label key={p.id} className="flex items-start gap-2 text-sm border border-slate-200 rounded-lg px-3 py-2">
                  <input type="checkbox" className="mt-1" checked={!!picked[p.id]} onChange={(e) => setPicked({ ...picked, [p.id]: e.target.checked })} />
                  <span className="flex-1">
                    <span className="font-medium">{p.name}</span>
                    <span className="text-slate-500"> · {rs(price)} per person{saved > 0 ? ` · saved discount ${saved}%` : ""}</span>
                    {showPreview && (
                      <span className="block text-xs mt-0.5" data-testid="preview">
                        {saved >= pct ? (
                          <span className="text-amber-700">Saved discount ({saved}%) is already as high, so this offer will not change the price of this package.</span>
                        ) : (
                          <span className="text-emerald-700">{rs(price * (1 - saved / 100))} -&gt; {rs(price * (1 - pct / 100))} per person</span>
                        )}
                      </span>
                    )}
                  </span>
                </label>
              );
            })}
          </div>
        </div>
      )}

      <div>
        <label className="text-sm font-medium block mb-1">Offer percent (5 to 50)</label>
        <input type="number" min="5" max="50" step="1" inputMode="numeric" className={`${inputCls} max-w-[140px]`} value={percent} onChange={(e) => setPercent(e.target.value)} placeholder="e.g. 20" />
        {percent !== "" && !pctOk && <p className="text-xs text-rose-600 mt-1">Whole numbers from 5 to 50 only.</p>}
      </div>

      <div>
        <label className="text-sm font-medium block mb-1">How long should it run?</label>
        <div className="flex flex-wrap gap-2">
          {DURATIONS.map((h) => (
            <button key={h} type="button" onClick={() => setDuration(h)} className={pill(duration === h)}>{h}h</button>
          ))}
          <button type="button" onClick={() => setDuration("custom")} className={pill(duration === "custom")}>Custom end time</button>
        </div>
        {duration === "custom" && (
          <div className="mt-2">
            <input
              type="datetime-local"
              className={`${inputCls} max-w-[260px]`}
              value={customEnd}
              min={istInputValue(nowMs + MIN_CUSTOM_MS)}
              max={istInputValue(nowMs + MAX_CUSTOM_MS)}
              onChange={(e) => setCustomEnd(e.target.value)}
            />
            <p className="text-xs text-slate-400 mt-1">India time (IST). At least 15 minutes and at most 72 hours from now.</p>
            {customEnd && customProblem() && <p className="text-xs text-rose-600 mt-1">{customProblem()}</p>}
          </div>
        )}
      </div>

      <div>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
          <span className="font-medium">Venue has agreed to this offer</span>
        </label>
      </div>
      <div>
        <label className="text-sm font-medium block mb-1">Note (how the venue agreed)</label>
        <textarea className={inputCls} rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Agreed on WhatsApp with owner on 4 Dec, 3 pm" />
      </div>

      {error && <p className="text-sm text-rose-600">{error}</p>}
      {message && <p className="text-sm text-emerald-700">{message}</p>}
      <button type="submit" disabled={saving} className="bg-slate-900 text-white text-sm font-medium rounded-lg px-4 py-2 disabled:opacity-50 self-start">
        Review offer
      </button>
    </form>
  );
}

// ---- container ----

export default function OffersAdmin({ session }) {
  const token = session.token;
  const [tab, setTab] = useState("active");
  const [active, setActive] = useState([]);
  const [ended, setEnded] = useState([]);
  const [venues, setVenues] = useState([]);
  const [loadError, setLoadError] = useState("");
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [confirmId, setConfirmId] = useState(null);
  const [endingId, setEndingId] = useState(null);
  const [endError, setEndError] = useState("");

  const load = useCallback(async () => {
    setLoadError("");
    const nowIso = new Date().toISOString();
    const sel = "select=id,venue_id,percent,starts_at,ends_at,agreement_note,ended_early_at,venues(name,city),venue_offer_packages(package_id,venue_packages(name))";
    try {
      const [a, e, v] = await Promise.all([
        sb(`/rest/v1/venue_offers?starts_at=lte.${nowIso}&ends_at=gt.${nowIso}&${sel}&order=starts_at.desc&limit=200`, { token }),
        sb(`/rest/v1/venue_offers?ends_at=lte.${nowIso}&${sel}&order=ends_at.desc&limit=30`, { token }),
        sb(`/rest/v1/venues?status=eq.approved&venue_state=eq.active&is_live=eq.true&select=id,name,city&order=name.asc`, { token }),
      ]);
      setActive(a || []);
      setEnded(e || []);
      setVenues(v || []);
      setNowMs(Date.now());
    } catch (err) {
      console.error(err);
      setLoadError("Couldn't load offers. Please refresh.");
    }
  }, [token]);
  useEffect(() => {
    load();
  }, [load]);

  // countdown refresh every 30 seconds
  useEffect(() => {
    const t = setInterval(() => setNowMs(Date.now()), 30000);
    return () => clearInterval(t);
  }, []);

  // when an offer's end time passes, move it to the ended list
  const nextEnd = active.reduce((m, o) => Math.min(m, new Date(o.ends_at).getTime()), Infinity);
  useEffect(() => {
    if (nowMs >= nextEnd) load();
  }, [nowMs, nextEnd, load]);

  async function endOffer(o) {
    setEndingId(o.id);
    setEndError("");
    try {
      await rpc(token, "admin_end_venue_offer", { p_offer_id: o.id });
      setConfirmId(null);
      await load();
    } catch (e) {
      setEndError(e.message);
    } finally {
      setEndingId(null);
    }
  }

  return (
    <div>
      <h1 className="text-xl font-semibold mb-4">Offers</h1>
      {loadError && <p className="text-sm text-rose-600 mb-3">{loadError}</p>}
      <div className="flex flex-wrap gap-2 mb-5">
        {[["active", `Active${active.length ? ` (${active.length})` : ""}`], ["ended", "Ended"], ["new", "Start a new offer"]].map(([k, label]) => (
          <button key={k} type="button" onClick={() => setTab(k)} className={pill(tab === k)}>{label}</button>
        ))}
      </div>
      {tab === "active" && (
        <ActiveOffersView offers={active} nowMs={nowMs} onEnd={endOffer} endingId={endingId} confirmId={confirmId} setConfirmId={setConfirmId} error={endError} />
      )}
      {tab === "ended" && <EndedOffersView offers={ended} />}
      {tab === "new" && <NewOfferForm venues={venues} token={token} onCreated={load} />}
    </div>
  );
}
