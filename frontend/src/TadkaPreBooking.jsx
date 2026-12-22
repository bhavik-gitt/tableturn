import { useState, useEffect, useMemo } from "react";

/* ---------- Bilingual text (EN / HI). Add more keys as needed ---------- */
const T = {
  en: {
    app: "Tadka Express", sub: "Restaurant Management System",
    tabs: { list: "Bookings", new: "New booking", kitchen: "Kitchen" },
    offline: "Offline. Changes will sync when you reconnect.",
    waiting: "Waiting to sync", synced: "Synced", syncNow: "Sync now",
    operator: "Operator name", vehicle: "Vehicle", bus: "Bus", car: "Car",
    vehNo: "Vehicle number", pax: "Passengers", thalis: "Thalis to prepare",
    arrival: "Expected arrival", notes: "Notes (optional)",
    save: "Save booking", update: "Save changes", cancelEdit: "Discard changes",
    modify: "Modify", cancelB: "Cancel booking", confirmCancel: "Yes, cancel",
    keep: "Keep booking", arrived: "Mark arrived", confirmArrival: "Confirm arrival",
    actualPax: "Passengers who arrived", inMin: (m) => `in ${m} min`, overdue: "Overdue",
    empty: "No upcoming bookings. Add one from New booking.",
    kEmpty: "Nothing arriving in the next 60 minutes.",
    kTitle: "Arriving in the next 60 minutes",
    tandoor: "Bus priority: Tandoor station only",
    required: "Fill this in", paxErr: "Enter 1 or more", cancelled: "Cancelled", arrivedS: "Arrived",
  },
  hi: {
    app: "तड़का एक्सप्रेस", sub: "रेस्टोरेंट मैनेजमेंट सिस्टम",
    tabs: { list: "बुकिंग", new: "नई बुकिंग", kitchen: "किचन" },
    offline: "ऑफ़लाइन। नेटवर्क आने पर बदलाव सिंक होंगे।",
    waiting: "सिंक का इंतज़ार", synced: "सिंक हो गया", syncNow: "अभी सिंक करें",
    operator: "ऑपरेटर का नाम", vehicle: "वाहन", bus: "बस", car: "कार",
    vehNo: "वाहन नंबर", pax: "यात्री", thalis: "तैयार करने वाली थाली",
    arrival: "पहुँचने का समय", notes: "नोट (वैकल्पिक)",
    save: "बुकिंग सेव करें", update: "बदलाव सेव करें", cancelEdit: "बदलाव छोड़ें",
    modify: "बदलें", cancelB: "बुकिंग रद्द करें", confirmCancel: "हाँ, रद्द करें",
    keep: "बुकिंग रखें", arrived: "पहुँच गए", confirmArrival: "आगमन की पुष्टि करें",
    actualPax: "पहुँचे यात्री", inMin: (m) => `${m} मिनट में`, overdue: "देर हो गई",
    empty: "कोई आने वाली बुकिंग नहीं। नई बुकिंग जोड़ें।",
    kEmpty: "अगले 60 मिनट में कोई नहीं आ रहा।",
    kTitle: "अगले 60 मिनट में आने वाले",
    tandoor: "बस प्राथमिकता: सिर्फ़ तंदूर स्टेशन",
    required: "यह भरें", paxErr: "1 या अधिक लिखें", cancelled: "रद्द", arrivedS: "पहुँच गए",
  },
};

const mins = (m) => new Date(Date.now() + m * 60000);
const SEED = [
  { id: 1, operator: "Mountain Riders", type: "bus", vehNo: "HP 01 A 4821", pax: 32, thalis: 30, at: mins(25), notes: "", status: "booked", sync: "synced" },
  { id: 2, operator: "Vaishno Travels", type: "bus", vehNo: "JK 02 B 1107", pax: 24, thalis: 24, at: mins(48), notes: "Two jain meals", status: "booked", sync: "synced" },
  { id: 3, operator: "Royal Coaches", type: "bus", vehNo: "PB 10 C 9034", pax: 40, thalis: 38, at: mins(140), notes: "", status: "booked", sync: "synced" },
];

const toLocalInput = (d) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
const fmt = (d) => d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
const minsLeft = (d) => Math.round((d.getTime() - Date.now()) / 60000);

export default function TadkaPreBooking() {
  const [lang, setLang] = useState("en");
  const [tab, setTab] = useState("list");
  const [online, setOnline] = useState(typeof navigator === "undefined" ? true : navigator.onLine);
  const [items, setItems] = useState(SEED);
  const [editing, setEditing] = useState(null);
  const [, tick] = useState(0);
  const t = T[lang];

  useEffect(() => {
    const on = () => setOnline(true), off = () => setOnline(false);
    window.addEventListener("online", on); window.addEventListener("offline", off);
    const iv = setInterval(() => tick((x) => x + 1), 30000);
    return () => { window.removeEventListener("online", on); window.removeEventListener("offline", off); clearInterval(iv); };
  }, []);

  const pending = items.filter((b) => b.sync === "waiting").length;
  const upcoming = useMemo(
    () => items.filter((b) => b.status === "booked").sort((a, b) => a.at - b.at),
    [items]
  );
  const kitchen = upcoming.filter((b) => minsLeft(b.at) <= 60);

  const save = (data) => {
    const sync = online ? "synced" : "waiting";
    setItems((list) =>
      data.id
        ? list.map((b) => (b.id === data.id ? { ...b, ...data, sync } : b))
        : [...list, { ...data, id: Date.now(), status: "booked", sync }]
    );
    setEditing(null); setTab("list");
  };
  const patch = (id, p) => setItems((l) => l.map((b) => (b.id === id ? { ...b, ...p, sync: online ? "synced" : "waiting" } : b)));
  const syncAll = () => setItems((l) => l.map((b) => ({ ...b, sync: "synced" })));

  return (
    <div className="tx">
      <style>{css}</style>
      <header>
        <div>
          <h1>{t.app}</h1>
          <p>{t.sub}</p>
        </div>
        <div className="row">
          <span className={"dot " + (online ? "on" : "off")} aria-hidden="true" />
          <button className="ghost" onClick={() => setLang(lang === "en" ? "hi" : "en")} aria-label="Language">
            {lang === "en" ? "हिन्दी" : "English"}
          </button>
        </div>
      </header>

      {!online && <div className="banner" role="status">{t.offline}</div>}
      {online && pending > 0 && (
        <div className="banner ok" role="status">
          {pending} {t.waiting} <button className="ghost" onClick={syncAll}>{t.syncNow}</button>
        </div>
      )}

      <nav>
        {["list", "new", "kitchen"].map((k) => (
          <button key={k} className={tab === k ? "act" : ""} onClick={() => { setTab(k); if (k !== "new") setEditing(null); }}>
            {t.tabs[k]}
          </button>
        ))}
      </nav>

      <main>
        {tab === "new" && <BookingForm key={editing?.id || "new"} t={t} initial={editing} onSave={save}
          onDiscard={() => { setEditing(null); setTab("list"); }} />}
        {tab === "list" && (
          <BookingList t={t} items={upcoming} patch={patch}
            onEdit={(b) => { setEditing(b); setTab("new"); }} />
        )}
        {tab === "kitchen" && (
          <section>
            <h2>{t.kTitle}</h2>
            <p className="note">{t.tandoor}</p>
            {kitchen.length === 0 && <p className="empty">{t.kEmpty}</p>}
            {kitchen.map((b) => (
              <article key={b.id} className="card kitchen">
                <div className="big">{Math.max(minsLeft(b.at), 0)}<small> min</small></div>
                <div>
                  <strong>{b.operator}</strong>
                  <div className="muted">{t[b.type]} · {b.vehNo} · {fmt(b.at)}</div>
                  <div>{b.thalis} thalis · {b.pax} {t.pax.toLowerCase()}</div>
                  {b.notes && <div className="muted">{b.notes}</div>}
                </div>
              </article>
            ))}
          </section>
        )}
      </main>
    </div>
  );
}

function BookingList({ t, items, patch, onEdit }) {
  const [cancelId, setCancelId] = useState(null);
  const [arriveId, setArriveId] = useState(null);
  const [actual, setActual] = useState("");
  if (!items.length) return <p className="empty">{t.empty}</p>;
  return (
    <section>
      {items.map((b) => {
        const m = minsLeft(b.at);
        return (
          <article key={b.id} className="card">
            <div className="between">
              <strong>{b.operator}</strong>
              <span className={"tag " + b.sync}>{b.sync === "waiting" ? t.waiting : t.synced}</span>
            </div>
            <div className="muted">{t[b.type]} · {b.vehNo}</div>
            <div className="between">
              <span>{fmt(b.at)} · {b.thalis} thalis · {b.pax} {t.pax.toLowerCase()}</span>
              <span className={m < 0 ? "late" : "muted"}>{m < 0 ? t.overdue : t.inMin(m)}</span>
            </div>
            {b.notes && <div className="muted">{b.notes}</div>}

            {arriveId === b.id ? (
              <div className="inline">
                <label>{t.actualPax}
                  <input type="number" min="1" value={actual} onChange={(e) => setActual(e.target.value)} />
                </label>
                <button className="primary" disabled={!(+actual > 0)}
                  onClick={() => { patch(b.id, { status: "arrived", actualPax: +actual }); setArriveId(null); }}>
                  {t.confirmArrival}
                </button>
              </div>
            ) : cancelId === b.id ? (
              <div className="inline">
                <button className="danger" onClick={() => { patch(b.id, { status: "cancelled" }); setCancelId(null); }}>{t.confirmCancel}</button>
                <button className="ghost" onClick={() => setCancelId(null)}>{t.keep}</button>
              </div>
            ) : (
              <div className="inline">
                <button className="primary" onClick={() => { setArriveId(b.id); setActual(String(b.pax)); }}>{t.arrived}</button>
                <button className="ghost" onClick={() => onEdit(b)}>{t.modify}</button>
                <button className="ghost warn" onClick={() => setCancelId(b.id)}>{t.cancelB}</button>
              </div>
            )}
          </article>
        );
      })}
    </section>
  );
}

function BookingForm({ t, initial, onSave, onDiscard }) {
  const [f, setF] = useState(initial ? { ...initial, at: toLocalInput(initial.at) } : {
    operator: "", type: "bus", vehNo: "", pax: "", thalis: "", at: toLocalInput(mins(90)), notes: "",
  });
  const [err, setErr] = useState({});
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  const submit = (e) => {
    e.preventDefault();
    const er = {};
    if (!f.operator.trim()) er.operator = t.required;
    if (!f.vehNo.trim()) er.vehNo = t.required;
    if (!(+f.pax > 0)) er.pax = t.paxErr;
    if (!(+f.thalis > 0)) er.thalis = t.paxErr;
    if (!f.at) er.at = t.required;
    setErr(er);
    if (Object.keys(er).length) return;
    onSave({ ...f, id: initial?.id, pax: +f.pax, thalis: +f.thalis, at: new Date(f.at) });
  };

  const Field = ({ k, label, ...rest }) => (
    <label>{label}
      <input value={f[k]} onChange={set(k)} aria-invalid={!!err[k]} {...rest} />
      {err[k] && <span className="err">{err[k]}</span>}
    </label>
  );

  return (
    <form onSubmit={submit} noValidate>
      <Field k="operator" label={t.operator} />
      <div className="seg" role="radiogroup" aria-label={t.vehicle}>
        {["bus", "car"].map((v) => (
          <button type="button" key={v} className={f.type === v ? "act" : ""} onClick={() => setF({ ...f, type: v })}>{t[v]}</button>
        ))}
      </div>
      <Field k="vehNo" label={t.vehNo} />
      <div className="two">
        <Field k="pax" label={t.pax} type="number" min="1" inputMode="numeric" />
        <Field k="thalis" label={t.thalis} type="number" min="1" inputMode="numeric" />
      </div>
      <Field k="at" label={t.arrival} type="datetime-local" />
      <Field k="notes" label={t.notes} />
      <button className="primary wide" type="submit">{initial ? t.update : t.save}</button>
      {initial && <button className="ghost wide" type="button" onClick={onDiscard}>{t.cancelEdit}</button>}
    </form>
  );
}

const css = `
.tx{--bg:#17140f;--card:#201c16;--line:#3a3329;--ink:#f6efe3;--mute:#a69b88;--chili:#e0452b;--tur:#f2b233;--ok:#6cc08b;
 max-width:480px;margin:0 auto;min-height:100vh;background:var(--bg);color:var(--ink);font-family:"Noto Sans","Noto Sans Devanagari",system-ui,sans-serif;font-size:16px}
.tx *{box-sizing:border-box}
.tx header{display:flex;justify-content:space-between;align-items:center;padding:20px 16px 12px;border-bottom:1px solid var(--line)}
.tx h1{margin:0;font-size:24px;font-weight:700}.tx header p{margin:2px 0 0;color:var(--mute);font-size:14px}
.tx h2{font-size:18px;margin:0 0 4px}
.tx .row{display:flex;gap:12px;align-items:center}
.tx .dot{width:12px;height:12px;border-radius:50%}.tx .dot.on{background:var(--ok)}.tx .dot.off{background:var(--chili)}
.tx .banner{margin:12px 16px 0;padding:12px 14px;border:1px solid var(--chili);border-radius:6px;color:#ffd6cf;font-size:14px;display:flex;justify-content:space-between;align-items:center;gap:8px}
.tx .banner.ok{border-color:var(--tur);color:var(--tur)}
.tx nav{display:flex;gap:8px;padding:14px 16px 0}
.tx nav button{flex:1}
.tx main{padding:16px}
.tx button{font:inherit;min-height:48px;padding:0 16px;border-radius:6px;border:1px solid var(--line);background:var(--card);color:var(--ink);cursor:pointer}
.tx button:focus-visible,.tx input:focus-visible{outline:3px solid var(--tur);outline-offset:2px}
.tx button.act{background:var(--tur);color:#1b1304;border-color:var(--tur);font-weight:700}
.tx .primary{background:var(--chili);border-color:var(--chili);color:#fff;font-weight:700}
.tx .primary:disabled{opacity:.4}
.tx .danger{background:#7d1f12;border-color:var(--chili);color:#fff}
.tx .ghost{background:transparent}.tx .warn{color:#ff9c8c}
.tx .wide{width:100%;margin-top:12px}
.tx .card{background:var(--card);border:1px solid var(--line);border-radius:8px;padding:14px;margin-bottom:12px;display:grid;gap:6px}
.tx .kitchen{grid-template-columns:84px 1fr;align-items:center;gap:14px;border-left:4px solid var(--tur)}
.tx .big{font-size:40px;font-weight:700;color:var(--tur);line-height:1}.tx .big small{font-size:14px;color:var(--mute)}
.tx .between{display:flex;justify-content:space-between;gap:8px;align-items:baseline}
.tx .muted{color:var(--mute);font-size:14px}.tx .late{color:var(--chili);font-weight:700;font-size:14px}
.tx .note{color:var(--tur);font-size:14px;margin:0 0 14px}
.tx .tag{font-size:12px;padding:3px 8px;border-radius:99px;border:1px solid var(--line)}
.tx .tag.waiting{color:var(--tur);border-color:var(--tur)}.tx .tag.synced{color:var(--ok)}
.tx .inline{display:flex;flex-wrap:wrap;gap:8px;margin-top:8px;align-items:end}
.tx .inline label{flex:1;min-width:140px}
.tx form{display:grid;gap:14px}
.tx label{display:grid;gap:6px;font-size:14px;color:var(--mute)}
.tx input{min-height:48px;padding:0 12px;border-radius:6px;border:1px solid var(--line);background:#120f0b;color:var(--ink);font:inherit}
.tx input[aria-invalid=true]{border-color:var(--chili)}
.tx .err{color:#ff9c8c;font-size:13px}
.tx .two{display:grid;grid-template-columns:1fr 1fr;gap:12px}
.tx .seg{display:grid;grid-template-columns:1fr 1fr;gap:8px}
.tx .empty{color:var(--mute);text-align:center;padding:32px 8px}
@media (prefers-reduced-motion:no-preference){.tx button{transition:background .15s}}
`;