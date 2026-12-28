"use strict";

// One-time reminders & background Wikipedia research (auto-picks Hindi wiki for Devanagari topics!).

function isDevanagari(text) {
  return /[\u0900-\u097F]/.test(String(text || ""));
}

async function researchTopic(topic, fetchImpl = fetch) {
  const clean = String(topic || "").trim();
  if (!clean) return { ok: false, error: "Topic is empty." };
  const lang = isDevanagari(clean) ? "hi" : "en";
  const url = `https://${lang}.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(clean.replace(/\s+/g, "_"))}`;
  try {
    const resp = await fetchImpl(url, {
      headers: { "User-Agent": "SkyDesk/1.3 (https://github.com/Rashterdeep/skydesk)" },
    });
    if (!resp.ok) {
      return { ok: false, error: `No Wikipedia summary found for "${clean}" (${resp.status}).` };
    }
    const data = await resp.json();
    return {
      ok: true,
      topic: data.title || clean,
      lang,
      summary: String(data.extract || "").slice(0, 700),
      sourceUrl: data.content_urls?.desktop?.page || `https://${lang}.wikipedia.org/`,
    };
  } catch (err) {
    return { ok: false, error: `Research failed: ${err.message || String(err)}` };
  }
}

class ReminderScheduler {
  constructor(onFire = () => {}) {
    this.onFire = onFire;
    this.jobs = new Map();
    this.nextId = 1;
  }

  schedule({ minutes = 1, message = "", topic = "" }) {
    const mins = Math.max(0.05, Math.min(1440, Number(minutes) || 1));
    const id = this.nextId++;
    const dueAt = Date.now() + mins * 60 * 1000;
    const timer = setTimeout(async () => {
      this.jobs.delete(id);
      if (topic) {
        const res = await researchTopic(topic);
        this.onFire({ id, type: "research", topic, result: res });
      } else {
        this.onFire({ id, type: "reminder", message: message || "Reminder!" });
      }
    }, mins * 60 * 1000);
    if (timer.unref) timer.unref();

    const job = { id, minutes: mins, dueAt, message, topic, timer };
    this.jobs.set(id, job);
    return { ok: true, id, minutes: mins, dueAt: new Date(dueAt).toISOString(), message, topic };
  }

  list() {
    return Array.from(this.jobs.values()).map(({ id, minutes, dueAt, message, topic }) => ({
      id,
      minutes,
      dueAt: new Date(dueAt).toISOString(),
      message,
      topic,
    }));
  }

  cancelAll() {
    for (const job of this.jobs.values()) clearTimeout(job.timer);
    this.jobs.clear();
  }
}

module.exports = { isDevanagari, researchTopic, ReminderScheduler };
