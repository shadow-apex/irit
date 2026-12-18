/**
 * electron/main/gemini-computer-use.mjs
 *
 * Vòng lặp Computer Use tự hành dùng Gemini Vision (+ Set-of-Marks OmniParser nếu đang bật).
 * Chạy khi người dùng giao tác vụ GUI phức tạp nhiều bước (start_computer_use_task)
 * mà không cần ANTHROPIC_API_KEY, cho phép Iris tự nhìn màn hình, suy luận và thao tác
 * liên hoàn tới khi hoàn tất giống OpenAI Operator / Computer Use.
 *
 * Module thuần Node (không import `electron` trực tiếp).
 */
import {
  captureScreenBase64,
  annotateWithOmniParser,
  typeTextNative,
  pressKeyCombo,
  clickMouseNative,
} from "../computer-session.mjs";
import { emitEvent, emitToRenderer } from "./events.mjs";
import {
  getAllGeminiKeys,
  getGenAiClient,
  withGeminiFailover,
  isRateLimitError,
} from "./gemini-keys.mjs";
import {
  activeWindowInfoTool,
  mouseControlTool,
  runTerminalCommandTool,
  invalidateOcrCache,
} from "./local-tools.mjs";
import { ensureOmniServer } from "./omni-server.mjs";
import { notifyIris } from "./notify-iris.mjs";

const MAX_STEPS = 15;
const STEP_TIMEOUT_MS = 28_000;

function parseBoxCoordinates(elementsText) {
  const map = new Map();
  if (!elementsText) return map;
  for (const m of elementsText.matchAll(/\[(\d+)\]\s*center=\((\d+),(\d+)\)/g)) {
    map.set(Number(m[1]), [Number(m[2]), Number(m[3])]);
  }
  return map;
}

function resolvePoint(step, boxMap, width, height) {
  if (step.box_id !== undefined && step.box_id !== null && boxMap.has(Number(step.box_id))) {
    return boxMap.get(Number(step.box_id));
  }
  const rx = Number(step.x);
  const ry = Number(step.y);
  if (!Number.isFinite(rx) || !Number.isFinite(ry)) return null;
  // Mặc định chuẩn 0..1000 theo tỉ lệ ảnh; nếu model trả > 1000 thì coi như pixel thật
  const px = rx <= 1000 ? Math.round((Math.max(0, rx) / 1000) * width) : Math.round(rx);
  const py = ry <= 1000 ? Math.round((Math.max(0, ry) / 1000) * height) : Math.round(ry);
  return [px, py];
}

async function askNextAction({ task, imageBase64, elementsText, activeWindow, history, stepIndex }) {
  const candidateModels = Array.from(
    new Set(
      [
        String(process.env.GEMINI_VISION_MODEL || "").trim(),
        "gemini-2.5-flash",
        "gemini-2.0-flash",
        "gemini-flash-latest",
      ].filter(Boolean),
    ),
  );

  const historyText =
    history.length > 0
      ? history
          .slice(-6)
          .map((h) => `- Step ${h.step}: ${h.action}${h.detail ? ` (${h.detail})` : ""} -> ${h.result}`)
          .join("\n")
      : "(chưa có bước nào)";

  const winLine = activeWindow?.title
    ? `Active window: "${activeWindow.title}" (${activeWindow.process_name || "unknown"})`
    : "Active window: unknown";

  const prompt = [
    `You are Iris Autonomous Computer Operator (step ${stepIndex}/${MAX_STEPS}).`,
    `User goal: "${task}"`,
    winLine,
    `Recent actions:\n${historyText}`,
    elementsText
      ? `OmniParser UI boxes:\n${elementsText}\nPrefer returning "box_id" from the list above whenever clicking a labeled box.`
      : `No OmniParser box list — estimate target coordinates on a 0..1000 normalized grid (x: 0=left..1000=right, y: 0=top..1000=bottom).`,
    `Return ONLY valid JSON for the SINGLE NEXT action:`,
    `{`,
    `  "thought": "short 1-line reasoning",`,
    `  "action": "click|double_click|right_click|type|paste|key|scroll|drag|open_app|run_command|wait|done|fail",`,
    `  "box_id": 0,`,
    `  "x": 500, "y": 300, "x2": 600, "y2": 400,`,
    `  "text": "text to type or paste",`,
    `  "key": "enter or ctrl+s",`,
    `  "amount": -500,`,
    `  "target": "app name or url for open_app",`,
    `  "command": "powershell command for run_command",`,
    `  "duration_ms": 800,`,
    `  "message": "final summary if action is done or fail"`,
    `}`,
    `Rules:`,
    `- Use "type" when you want keystroke-by-keystroke typing (or when user said "gõ"); use "paste" when filling text quickly via clipboard (or when user said "nhập").`,
    `- Use "open_app" to launch apps/URLs cleanly instead of hunting Start Menu icons.`,
    `- Use "run_command" when a shell/PowerShell action is much faster and safer than clicking.`,
    `- Only return "done" AFTER you visually verify on the screenshot that the goal is complete.`,
  ].join("\n");

  const mimeType = imageBase64.startsWith("iVBORw0KGgo") ? "image/png" : "image/jpeg";

  let timer = null;
  try {
    const res = await Promise.race([
      withGeminiFailover(
        async (apiKey) => {
          const client = getGenAiClient(apiKey);
          let lastErr = null;
          for (const model of candidateModels) {
            try {
              return await client.models.generateContent({
                model,
                contents: [
                  { inlineData: { mimeType, data: imageBase64 } },
                  { text: prompt },
                ],
                config: { responseMimeType: "application/json", temperature: 0.1 },
              });
            } catch (err) {
              lastErr = err;
              if (isRateLimitError(err)) continue;
              const status = err?.status ?? err?.code ?? err?.httpStatus;
              if (status === 404 || status === 400 || /not found|404|deprecated|unsupported/i.test(String(err?.message || ""))) {
                continue;
              }
              throw err;
            }
          }
          throw lastErr || new Error("Gemini Vision failed for autonomous computer session.");
        },
        { purpose: "vision", preferVision: true },
      ),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(`Vision step timed out (${STEP_TIMEOUT_MS / 1000}s)`)), STEP_TIMEOUT_MS);
      }),
    ]);

    const raw = String(res?.text || "").trim();
    const match = raw.match(/\{[\s\S]*\}/);
    if (!match) throw new Error("Model did not return JSON action.");
    return JSON.parse(match[0]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function runGeminiComputerSession(taskDescription, onStream, shouldCancel) {
  if (getAllGeminiKeys({ purpose: "vision", preferVision: true }).length === 0) {
    const msg = "Chưa có GEMINI_API_KEY / GEMINI_VISION_API_KEY để chạy Computer Use tự hành.";
    onStream?.({ text: msg });
    return { status: "error", error: msg };
  }

  const { openUrlOrApp } = await import("./computer-use-tools.mjs");
  const history = [];
  let finalStatus = "completed";
  let finalMessage = `Đã hoàn tất tác vụ: ${taskDescription}`;

  for (let step = 1; step <= MAX_STEPS; step++) {
    if (shouldCancel?.()) {
      onStream?.({ text: "*Đã dừng tác vụ Computer Use theo yêu cầu.*" });
      return { status: "cancelled" };
    }

    const { base64, width, height } = await captureScreenBase64();
    const omniUp = await ensureOmniServer({ timeoutMs: 800 }).catch(() => false);
    const annotated = omniUp
      ? await annotateWithOmniParser(base64, width, height, onStream)
      : { base64, elementsText: "", annotated: false };
    const activeWin = await activeWindowInfoTool({ no_cache: true }).catch(() => null);

    let plan;
    try {
      plan = await askNextAction({
        task: taskDescription,
        imageBase64: annotated.base64,
        elementsText: annotated.elementsText,
        activeWindow: activeWin,
        history,
        stepIndex: step,
      });
    } catch (err) {
      finalStatus = "error";
      finalMessage = `Lỗi bước ${step}: ${err.message}`;
      onStream?.({ text: finalMessage });
      break;
    }

    if (shouldCancel?.()) {
      return { status: "cancelled" };
    }

    const action = String(plan?.action || "").trim().toLowerCase();
    const thought = String(plan?.thought || "").trim();
    if (thought) onStream?.({ text: `[Bước ${step}] ${thought}` });
    emitToRenderer("iris:tool-status", {
      state: "running",
      name: "start_computer_use_task",
      label: `Computer Use (${step}/${MAX_STEPS}): ${action}`,
    });

    if (action === "done") {
      finalStatus = "completed";
      finalMessage = String(plan?.message || finalMessage);
      onStream?.({ text: finalMessage });
      break;
    }
    if (action === "fail") {
      finalStatus = "error";
      finalMessage = String(plan?.message || `Không thể hoàn thành: ${taskDescription}`);
      onStream?.({ text: finalMessage });
      break;
    }

    const boxMap = parseBoxCoordinates(annotated.elementsText);
    let outcome = "ok";
    let detail = "";

    try {
      invalidateOcrCache();
      if (action === "click" || action === "double_click" || action === "right_click") {
        const pt = resolvePoint(plan, boxMap, width, height);
        if (!pt) throw new Error("Thiếu toạ độ hoặc box_id để click.");
        const [px, py] = pt;
        detail = `${px},${py}`;
        const res = await mouseControlTool({
          action: "click",
          x: px,
          y: py,
          button: action === "right_click" ? "right" : "left",
          double: action === "double_click",
        });
        if (res?.status === "error") {
          await clickMouseNative(px, py, action === "right_click" ? "right" : "left");
        }
      } else if (action === "drag") {
        const pt1 = resolvePoint(plan, boxMap, width, height);
        const rx2 = Number(plan.x2);
        const ry2 = Number(plan.y2);
        if (!pt1 || !Number.isFinite(rx2) || !Number.isFinite(ry2)) {
          throw new Error("Thiếu toạ độ drag.");
        }
        const x2 = rx2 <= 1000 ? Math.round((Math.max(0, rx2) / 1000) * width) : Math.round(rx2);
        const y2 = ry2 <= 1000 ? Math.round((Math.max(0, ry2) / 1000) * height) : Math.round(ry2);
        detail = `${pt1[0]},${pt1[1]} -> ${x2},${y2}`;
        await mouseControlTool({ action: "drag", x: pt1[0], y: pt1[1], x2, y2 });
      } else if (action === "scroll") {
        const amt = Number(plan.amount ?? -500);
        detail = String(amt);
        await mouseControlTool({ action: "scroll", amount: amt });
      } else if (action === "type" || action === "paste") {
        const text = String(plan.text ?? "");
        detail = text.slice(0, 30);
        if (plan.x !== undefined || plan.box_id !== undefined) {
          const pt = resolvePoint(plan, boxMap, width, height);
          if (pt) {
            await clickMouseNative(pt[0], pt[1], "left");
            await new Promise((r) => setTimeout(r, 90));
          }
        }
        await typeTextNative(text, { mode: action === "type" ? "type" : "paste" });
      } else if (action === "key") {
        const k = String(plan.key || plan.text || "").trim();
        detail = k;
        if (!k) throw new Error("Thiếu tên phím.");
        await pressKeyCombo(k);
      } else if (action === "open_app") {
        const target = String(plan.target || plan.text || "").trim();
        detail = target;
        const isUrl = /^https?:\/\//i.test(target);
        const r = await openUrlOrApp({ target, is_url: isUrl });
        if (r?.status === "error") outcome = r.error || "error";
        await new Promise((r2) => setTimeout(r2, 650));
      } else if (action === "run_command") {
        const cmd = String(plan.command || plan.text || "").trim();
        detail = cmd.slice(0, 40);
        const r = await runTerminalCommandTool({ command: cmd, shell: "powershell" });
        outcome = r?.status === "success" ? `ok: ${String(r.stdout || "").slice(0, 120)}` : `err: ${r?.error || r?.stderr || "failed"}`;
      } else if (action === "wait") {
        const ms = Math.max(200, Math.min(Number(plan.duration_ms || 1000), 5000));
        detail = `${ms}ms`;
        await new Promise((r) => setTimeout(r, ms));
      } else {
        outcome = `unknown_action: ${action}`;
      }
    } catch (err) {
      outcome = `error: ${err.message}`;
    }

    history.push({ step, action, detail, result: outcome });
    await new Promise((r) => setTimeout(r, 350));
  }

  emitEvent({
    type: "log",
    level: finalStatus === "error" ? "warn" : "info",
    message: `[GeminiComputerUse] ${finalStatus}: ${finalMessage}`,
  });

  notifyIris([
    "SYSTEM_EVENT_COMPUTER_USE_COMPLETE",
    `task: ${taskDescription}`,
    `status: ${finalStatus}`,
    `summary: ${finalMessage}`,
    "instructions_to_iris: Briefly inform the user in 1 short sentence about the outcome.",
  ]);

  return { status: finalStatus, message: finalMessage, steps: history.length };
}
