import { useEffect, useState } from "react";
import { X, Smartphone, Mic } from "lucide-react";

// BUGFIX-COMP-QR-01: Hiển thị QR WebRTC (video + mic) kết nối tới
// companion-server.mjs (cổng 8444) để dùng điện thoại làm camera + mic cho Iris.
export default function CompanionQR({ onClose }: { onClose: () => void }) {
  const [voiceUrl, setVoiceUrl] = useState<string | null>(null);
  const [voiceError, setVoiceError] = useState<string | null>(null);

  // QR WebRTC (video + mic) trỏ thẳng tới companion.html, mang theo token xác thực
  // — đây là kênh mà companionStream / CompanionWebRTC / CompanionLiveView lắng nghe.
  useEffect(() => {
    let cancelled = false;
    let timer: number | undefined;

    const poll = async () => {
      if (cancelled) return;
      if (!window.iris?.getLocalIp || !window.iris?.getCompanionWsToken) {
        if (!cancelled) setVoiceError("Bản build này thiếu API getLocalIp/getCompanionWsToken.");
        return;
      }
      try {
        const [ip, token] = await Promise.all([
          window.iris.getLocalIp(),
          window.iris.getCompanionWsToken(),
        ]);
        if (cancelled) return;
        if (!token) {
          // FIX-COMP-AUTOSTART: companion server giờ tự khởi động ngay khi
          // app mở (main.mjs gọi startCompanionServer() ngay sau
          // createWindow(), không còn đợi startLive() nữa) — nên token này
          // thường chỉ null trong vài trăm ms đầu lúc app khởi động, hoặc
          // nếu port 8080/8444 bị chiếm khiến server không lên được (xem log
          // terminal `npm run dev` để biết chi tiết).
          setVoiceUrl(null);
          setVoiceError("Companion server đang khởi động, vui lòng đợi vài giây rồi thử lại...");
        } else if (ip && ip !== "localhost") {
          setVoiceUrl(`https://${ip}:8444/companion.html?token=${encodeURIComponent(token)}`);
          setVoiceError(null);
        } else {
          setVoiceError("Không lấy được IP LAN của máy tính — kiểm tra kết nối mạng.");
        }
      } catch (err) {
        if (!cancelled) setVoiceError("Lỗi khi lấy thông tin kết nối.");
      }
      if (!cancelled) timer = window.setTimeout(poll, 2000);
    };

    poll();
    return () => {
      cancelled = true;
      if (timer) window.clearTimeout(timer);
    };
  }, []);

  const activeUrl = voiceUrl;
  const qrImgUrl = activeUrl ? `https://api.qrserver.com/v1/create-qr-code/?size=250x250&data=${encodeURIComponent(activeUrl)}` : null;

  return (
    <div className="history-backdrop" onClick={onClose} style={{ zIndex: 1000, position: "fixed", inset: 0, backgroundColor: "rgba(0,0,0,0.8)", display: "flex", flexDirection: "column", padding: 40, alignItems: "center", justifyContent: "center" }}>
      <div onClick={(e) => e.stopPropagation()} style={{ backgroundColor: "#111", borderRadius: 12, display: "flex", flexDirection: "column", overflow: "hidden", border: "1px solid #333", boxShadow: "0 10px 40px rgba(0,0,0,0.5)", width: 450, maxWidth: "100%" }}>
        <div style={{ padding: "16px 24px", borderBottom: "1px solid #222", display: "flex", justifyContent: "space-between", alignItems: "center", backgroundColor: "#181818" }}>
          <h2 style={{ margin: 0, fontSize: 18, display: "flex", alignItems: "center", gap: 10, color: "#eee" }}>
            <Smartphone size={22} style={{ color: "rgb(40, 205, 170)" }} />
            Iris Companion
          </h2>
          <button className="t-btn small" onClick={onClose} title="Đóng (X / Esc)"><X size={18} /></button>
        </div>

        <div style={{ display: "flex", borderBottom: "1px solid #222" }}>
          <div
            style={{
              flex: 1, padding: "10px 0",
              background: "#181818",
              color: "rgb(40, 205, 170)",
              borderBottom: "2px solid rgb(40, 205, 170)",
              display: "flex", alignItems: "center", justifyContent: "center", gap: 6, fontSize: 13, fontWeight: 600,
            }}
          >
            <Mic size={14} /> Camera + Mic WebRTC
          </div>
        </div>

        <div style={{ padding: "30px", display: "flex", flexDirection: "column", alignItems: "center", gap: 20 }}>
          <div style={{ color: "#aaa", textAlign: "center", margin: 0, lineHeight: 1.5, fontSize: 14 }}>
            Quét mã này bằng camera điện thoại để mở camera + <strong>mic</strong> — nói vào mic điện thoại sẽ ra lệnh cho Iris giống hệt như nói qua mic laptop.
          </div>

          <div style={{ width: 250, height: 250, backgroundColor: "#fff", borderRadius: 12, padding: 10, display: "flex", alignItems: "center", justifyContent: "center" }}>
            {qrImgUrl ? (
              <img src={qrImgUrl} alt="QR kết nối mic Iris" style={{ width: "100%", height: "100%", objectFit: "contain" }} />
            ) : (
              <div style={{ color: "#d32f2f", fontWeight: "bold", textAlign: "center", fontSize: 13, padding: 10 }}>
                Chưa có mã để quét!<br/><br/>
                <span style={{ fontSize: 12, fontWeight: "normal", color: "#000" }}>
                  {voiceError || "Đang chờ companion server khởi động..."}
                </span>
              </div>
            )}
          </div>

          <div style={{ background: "#152a1e", border: "1px solid "  + (activeUrl ? "#255a3a" : "#2a2a2a"), borderRadius: 8, padding: 16, width: "100%" }}>
            <div style={{ color: "#eee", fontWeight: "bold", marginBottom: 8, fontSize: 13 }}>
              URL kết nối (dành cho dán thủ công)
            </div>
            {activeUrl ? (
              <>
                <code
                  onClick={() => navigator.clipboard?.writeText(activeUrl)}
                  title="Bấm để copy"
                  style={{ display: "block", background: "#000", padding: "8px 10px", borderRadius: 4, fontSize: 12, color: "rgb(40, 205, 170)", wordBreak: "break-all", cursor: "pointer" }}
                >
                  {activeUrl}
                </code>
                <div style={{ color: "#888", fontSize: 11, marginTop: 6 }}>
                  Điện thoại và máy tính phải cùng mạng LAN/WiFi. Trình duyệt sẽ cảnh báo chứng chỉ tự ký (mkcert) — bấm "Tiếp tục"/"Nâng cao" để vào.
                </div>
              </>
            ) : (
              <div style={{ color: "#888", fontSize: 12 }}>
                Đang chờ hệ thống khởi động...
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
