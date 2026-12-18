import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const LOCAL_MEMORY_FILE = path.join(os.homedir(), ".iris", "memory.json");

function readLocalMemories() {
  try {
    if (!fs.existsSync(LOCAL_MEMORY_FILE)) return [];
    const data = JSON.parse(fs.readFileSync(LOCAL_MEMORY_FILE, "utf8"));
    return Array.isArray(data) ? data : [];
  } catch {
    return [];
  }
}

function writeLocalMemories(items) {
  try {
    fs.mkdirSync(path.dirname(LOCAL_MEMORY_FILE), { recursive: true });
    fs.writeFileSync(LOCAL_MEMORY_FILE, JSON.stringify(items, null, 2), "utf8");
  } catch (e) {
    console.error("[Memory] Failed to write local memory file:", e.message);
  }
}

export function stopMemoryServer() {
  // No-op: local JSON memory does not run a background database server.
}

export async function saveToMemory(text) {
  const id = crypto.randomUUID();
  const items = readLocalMemories();
  items.push({ id, text: String(text || ""), timestamp: Date.now() });
  writeLocalMemories(items);
  return { status: "success", id, message: "Saved to local memory." };
}

export async function queryMemory(query) {
  const items = readLocalMemories();
  const q = String(query || "").toLowerCase().trim();
  const tokens = q.split(/\s+/).filter(Boolean);
  const scored = items
    .map((item) => {
      const doc = String(item.text || "");
      const lower = doc.toLowerCase();
      const score = tokens.reduce((acc, t) => acc + (lower.includes(t) ? 1 : 0), 0);
      return { doc, score, ts: item.timestamp || 0 };
    })
    .filter((x) => tokens.length === 0 || x.score > 0)
    .sort((a, b) => b.score - a.score || b.ts - a.ts)
    .slice(0, 3)
    .map((x) => x.doc);
  return { status: "success", memories: scored };
}
