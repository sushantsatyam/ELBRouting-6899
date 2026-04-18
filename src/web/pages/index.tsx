import { useState, useEffect, useRef, useCallback } from "react";

type Method = "round-robin" | "least-connections" | "ip-hash" | "least-response";

interface Server {
  id: number;
  connections: number;
  responseTime: number;
  label: string;
  totalHandled: number;
}

const METHODS: { id: Method; label: string; color: string }[] = [
  { id: "round-robin", label: "Round Robin", color: "#38bdf8" },
  { id: "least-connections", label: "Least Connections", color: "#818cf8" },
  { id: "ip-hash", label: "IP Hash", color: "#34d399" },
  { id: "least-response", label: "Least Response Time", color: "#fb923c" },
];

const SERVER_COUNT = 5;

function makeServers(): Server[] {
  return Array.from({ length: SERVER_COUNT }, (_, i) => ({
    id: i + 1,
    connections: Math.floor(Math.random() * 4),
    responseTime: [35, 120, 55, 185, 70][i],
    label: `Server ${i + 1}`,
    totalHandled: 0,
  }));
}

function getRandomIP(): string {
  const pools = [
    "192.0.2.",
    "203.0.113.",
    "198.51.100.",
    "10.0.0.",
    "172.16.0.",
  ];
  const pool = pools[Math.floor(Math.random() * pools.length)];
  return pool + Math.floor(Math.random() * 254 + 1);
}

function hashIP(ip: string, n: number): number {
  let hash = 0;
  for (let i = 0; i < ip.length; i++) {
    hash = (hash * 31 + ip.charCodeAt(i)) & 0xffffffff;
  }
  return Math.abs(hash) % n;
}

interface Packet {
  id: number;
  ip: string;
  targetServer: number;
  phase: "flying" | "hit" | "done";
  startTime: number;
}

function ServerBox({
  server,
  active,
  color,
  highlight,
}: {
  server: Server;
  active: boolean;
  color: string;
  highlight?: string;
}) {
  const barWidth = Math.min((server.connections / 8) * 100, 100);

  return (
    <div
      className="relative rounded-xl border p-3 transition-all duration-300"
      style={{
        background: active ? `${color}15` : "#111827",
        borderColor: active ? color : "#1e2d45",
        boxShadow: active ? `0 0 16px ${color}40` : "none",
        transform: active ? "scale(1.03)" : "scale(1)",
      }}
    >
      {/* Server icon */}
      <div className="flex items-center gap-2 mb-2">
        <div
          className="w-6 h-6 rounded flex items-center justify-center text-xs font-bold"
          style={{ background: active ? color : "#1e2d45", color: active ? "#000" : "#64748b" }}
        >
          {server.id}
        </div>
        <span className="text-xs font-mono" style={{ color: active ? color : "#94a3b8" }}>
          {server.label}
        </span>
        {active && (
          <span
            className="ml-auto text-xs px-1.5 py-0.5 rounded font-bold animate-pulse"
            style={{ background: `${color}30`, color }}
          >
            ←
          </span>
        )}
      </div>

      {/* Connections bar */}
      <div className="mb-1">
        <div className="flex justify-between text-xs mb-0.5" style={{ color: "#64748b" }}>
          <span>Connections</span>
          <span style={{ color: "#94a3b8" }}>{server.connections}</span>
        </div>
        <div className="h-1.5 rounded-full" style={{ background: "#1e2d45" }}>
          <div
            className="h-1.5 rounded-full transition-all duration-500"
            style={{ width: `${barWidth}%`, background: color }}
          />
        </div>
      </div>

      {/* Response time */}
      <div className="flex justify-between text-xs mt-1.5">
        <span style={{ color: "#64748b" }}>Response</span>
        <span
          className="font-mono"
          style={{
            color: server.responseTime < 80 ? "#34d399" : server.responseTime < 150 ? "#fb923c" : "#f87171",
          }}
        >
          {server.responseTime}ms
        </span>
      </div>

      {/* Total handled */}
      <div className="flex justify-between text-xs mt-0.5">
        <span style={{ color: "#64748b" }}>Handled</span>
        <span className="font-mono" style={{ color: "#94a3b8" }}>
          {server.totalHandled}
        </span>
      </div>

      {highlight && (
        <div
          className="mt-1.5 text-xs text-center py-0.5 rounded font-bold"
          style={{ background: `${color}20`, color }}
        >
          {highlight}
        </div>
      )}
    </div>
  );
}

function PacketBall({ packet, color }: { packet: Packet; color: string }) {
  return (
    <div
      className="absolute flex items-center gap-1.5 text-xs font-mono px-2 py-1 rounded-full border animate-pulse"
      style={{
        background: `${color}20`,
        borderColor: color,
        color,
        top: "50%",
        left: "50%",
        transform: "translate(-50%, -50%)",
        whiteSpace: "nowrap",
        zIndex: 10,
        transition: "opacity 0.3s",
        opacity: packet.phase === "done" ? 0 : 1,
      }}
    >
      <span>📦</span>
      <span>{packet.ip}</span>
    </div>
  );
}

const METHOD_DESCRIPTIONS: Record<Method, { title: string; description: string; rule: string; color: string }> = {
  "round-robin": {
    title: "Round Robin",
    description: "Traffic is distributed evenly, one server at a time, cycling through all available servers in order. No server state is considered.",
    rule: "Next request → next server in the cycle",
    color: "#38bdf8",
  },
  "least-connections": {
    title: "Least Connections",
    description: "Each new request goes to whichever server currently has the fewest active connections. Great for long-lived connections.",
    rule: "Next request → server with fewest active connections",
    color: "#818cf8",
  },
  "ip-hash": {
    title: "IP Hash",
    description: "The client's IP address is hashed to always route them to the same server. Ensures session persistence (sticky sessions).",
    rule: "hash(client IP) mod N → always same server",
    color: "#34d399",
  },
  "least-response": {
    title: "Least Response Time",
    description: "Routes traffic to whichever server is responding fastest right now. Minimizes latency for real-time applications.",
    rule: "Next request → server with lowest response time",
    color: "#fb923c",
  },
};

let packetCounter = 0;

export default function Index() {
  const [method, setMethod] = useState<Method>("round-robin");
  const [servers, setServers] = useState<Server[]>(makeServers());
  const [rrIndex, setRrIndex] = useState(0);
  const [packets, setPackets] = useState<Packet[]>([]);
  const [activeServer, setActiveServer] = useState<number | null>(null);
  const [isRunning, setIsRunning] = useState(false);
  const [clientIP, setClientIP] = useState(getRandomIP());
  const [log, setLog] = useState<{ msg: string; color: string }[]>([]);
  const logRef = useRef<HTMLDivElement>(null);
  const rrRef = useRef(0);
  const serversRef = useRef(servers);
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  serversRef.current = servers;

  const appendLog = useCallback((msg: string, color: string) => {
    setLog((l) => [...l.slice(-6), { msg, color }]);
  }, []);

  const sendPacket = useCallback(
    (forceIP?: string) => {
      const ip = forceIP || clientIP;
      const srv = [...serversRef.current];
      let targetIdx = 0;
      let reason = "";

      if (method === "round-robin") {
        targetIdx = rrRef.current % SERVER_COUNT;
        rrRef.current = (rrRef.current + 1) % SERVER_COUNT;
        setRrIndex(rrRef.current);
        reason = `Turn ${rrRef.current}`;
      } else if (method === "least-connections") {
        targetIdx = srv.reduce(
          (best, s, i) => (s.connections < srv[best].connections ? i : best),
          0
        );
        reason = `Min connections (${srv[targetIdx].connections})`;
      } else if (method === "ip-hash") {
        targetIdx = hashIP(ip, SERVER_COUNT);
        reason = `hash("${ip}") = ${targetIdx + 1}`;
      } else {
        targetIdx = srv.reduce(
          (best, s, i) => (s.responseTime < srv[best].responseTime ? i : best),
          0
        );
        reason = `Fastest (${srv[targetIdx].responseTime}ms)`;
      }

      const target = srv[targetIdx];
      const pkt: Packet = {
        id: ++packetCounter,
        ip,
        targetServer: target.id,
        phase: "flying",
        startTime: Date.now(),
      };

      setPackets((p) => [...p.slice(-2), pkt]);
      setActiveServer(target.id);

      const info = METHOD_DESCRIPTIONS[method];
      appendLog(
        `${ip} → Server ${target.id}  [${reason}]`,
        info.color
      );

      // Update server stats
      setServers((prev) =>
        prev.map((s, i) =>
          i === targetIdx
            ? {
                ...s,
                connections: s.connections + 1,
                totalHandled: s.totalHandled + 1,
              }
            : s
        )
      );

      // Release connection after delay
      setTimeout(() => {
        setServers((prev) =>
          prev.map((s, i) =>
            i === targetIdx
              ? { ...s, connections: Math.max(0, s.connections - 1) }
              : s
          )
        );
        setActiveServer(null);
        setPackets((p) => p.filter((pk) => pk.id !== pkt.id));
      }, 900);
    },
    [method, clientIP, appendLog]
  );

  const toggleAuto = () => {
    if (isRunning) {
      if (intervalRef.current) clearInterval(intervalRef.current);
      setIsRunning(false);
    } else {
      setIsRunning(true);
      intervalRef.current = setInterval(() => {
        const ip = method === "ip-hash" ? clientIP : getRandomIP();
        sendPacket(ip);
      }, 1000);
    }
  };

  useEffect(() => {
    return () => {
      if (intervalRef.current) clearInterval(intervalRef.current);
    };
  }, []);

  // Stop auto when method changes
  useEffect(() => {
    if (intervalRef.current) clearInterval(intervalRef.current);
    setIsRunning(false);
    setActiveServer(null);
    setLog([]);
  }, [method]);

  useEffect(() => {
    if (logRef.current) {
      logRef.current.scrollTop = logRef.current.scrollHeight;
    }
  }, [log]);

  const info = METHOD_DESCRIPTIONS[method];

  function getHighlight(server: Server): string | undefined {
    if (method === "least-connections") {
      const min = Math.min(...servers.map((s) => s.connections));
      if (server.connections === min) return "Fewest connections";
    } else if (method === "least-response") {
      const min = Math.min(...servers.map((s) => s.responseTime));
      if (server.responseTime === min) return "Fastest";
    } else if (method === "ip-hash") {
      const idx = hashIP(clientIP, SERVER_COUNT);
      if (server.id === idx + 1) return `Mapped from IP`;
    }
    return undefined;
  }

  return (
    <div className="min-h-screen p-4 md:p-8" style={{ background: "#0a0e1a" }}>
      {/* Header */}
      <div className="max-w-5xl mx-auto">
        <div className="mb-6 animate-fadeInUp">
          <div className="flex items-center gap-3 mb-1">
            <div className="w-2 h-8 rounded-full" style={{ background: info.color }} />
            <h1 className="text-2xl font-bold" style={{ fontFamily: "Space Grotesk, sans-serif" }}>
              ELB Routing Methods
            </h1>
          </div>
          <p className="text-sm ml-5" style={{ color: "#64748b" }}>
            Interactive visualizer — watch how traffic gets routed to servers
          </p>
        </div>

        {/* Method Tabs */}
        <div className="flex flex-wrap gap-2 mb-6">
          {METHODS.map((m) => (
            <button
              key={m.id}
              onClick={() => setMethod(m.id)}
              className="px-4 py-2 rounded-lg text-sm font-semibold transition-all duration-200 border"
              style={{
                background: method === m.id ? `${m.color}20` : "#111827",
                borderColor: method === m.id ? m.color : "#1e2d45",
                color: method === m.id ? m.color : "#64748b",
                boxShadow: method === m.id ? `0 0 12px ${m.color}40` : "none",
              }}
            >
              {m.label}
            </button>
          ))}
        </div>

        {/* Info card */}
        <div
          className="rounded-xl border p-4 mb-6 animate-fadeInUp"
          style={{ background: "#111827", borderColor: info.color + "40" }}
        >
          <div className="flex items-start gap-3">
            <div
              className="w-2 h-2 rounded-full mt-1.5 shrink-0"
              style={{ background: info.color }}
            />
            <div>
              <h2 className="font-bold mb-1" style={{ color: info.color }}>
                {info.title}
              </h2>
              <p className="text-sm mb-2" style={{ color: "#94a3b8" }}>
                {info.description}
              </p>
              <code
                className="text-xs px-2 py-1 rounded font-mono"
                style={{ background: `${info.color}15`, color: info.color }}
              >
                {info.rule}
              </code>
            </div>
          </div>
        </div>

        {/* Main layout */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {/* Left: Client + LB */}
          <div className="flex flex-col gap-4">
            {/* Client */}
            <div
              className="rounded-xl border p-4"
              style={{ background: "#111827", borderColor: "#1e2d45" }}
            >
              <div className="text-xs font-bold mb-2" style={{ color: "#64748b" }}>
                CLIENT
              </div>
              <div
                className="rounded-lg p-3 mb-3 font-mono text-sm text-center"
                style={{ background: "#0a0e1a", color: info.color, border: `1px solid ${info.color}30` }}
              >
                {clientIP}
              </div>

              {method === "ip-hash" && (
                <button
                  className="w-full text-xs py-1.5 rounded-lg mb-2 font-semibold transition-colors"
                  style={{ background: "#1e2d45", color: "#94a3b8" }}
                  onClick={() => setClientIP(getRandomIP())}
                >
                  New IP
                </button>
              )}

              <div
                className="rounded-lg p-2 text-center text-xs"
                style={{ background: "#0a0e1a", color: "#64748b" }}
              >
                ↓ sends request ↓
              </div>
            </div>

            {/* Load Balancer */}
            <div
              className="rounded-xl border p-4 relative overflow-hidden"
              style={{
                background: `${info.color}10`,
                borderColor: info.color + "60",
              }}
            >
              {packets.length > 0 && (
                <PacketBall packet={packets[packets.length - 1]} color={info.color} />
              )}
              <div className="text-xs font-bold mb-1" style={{ color: info.color }}>
                LOAD BALANCER
              </div>
              <div className="text-xs mb-3" style={{ color: "#64748b" }}>
                {info.title}
              </div>
              <div
                className="text-xs p-2 rounded font-mono"
                style={{ background: "#0a0e1a", color: "#94a3b8" }}
              >
                {method === "round-robin" && `Next: Server ${(rrRef.current % 5) + 1}`}
                {method === "least-connections" &&
                  `Min conn: ${Math.min(...servers.map((s) => s.connections))}`}
                {method === "ip-hash" && `Hash(IP) % ${SERVER_COUNT} = ${hashIP(clientIP, SERVER_COUNT) + 1}`}
                {method === "least-response" &&
                  `Fastest: ${Math.min(...servers.map((s) => s.responseTime))}ms`}
              </div>
            </div>

            {/* Controls */}
            <div
              className="rounded-xl border p-4 flex flex-col gap-2"
              style={{ background: "#111827", borderColor: "#1e2d45" }}
            >
              <button
                onClick={() => sendPacket()}
                className="w-full py-2.5 rounded-lg text-sm font-bold transition-all duration-150 active:scale-95"
                style={{
                  background: `${info.color}20`,
                  border: `1px solid ${info.color}60`,
                  color: info.color,
                }}
              >
                Send 1 Request
              </button>
              <button
                onClick={toggleAuto}
                className="w-full py-2.5 rounded-lg text-sm font-bold transition-all duration-150"
                style={{
                  background: isRunning ? "#f8717120" : "#1e2d45",
                  border: `1px solid ${isRunning ? "#f87171" : "#2d3f5a"}`,
                  color: isRunning ? "#f87171" : "#94a3b8",
                }}
              >
                {isRunning ? "⏹ Stop Auto" : "▶ Auto Send"}
              </button>
              <button
                onClick={() => {
                  setServers(makeServers());
                  setLog([]);
                  setActiveServer(null);
                  rrRef.current = 0;
                }}
                className="w-full py-2 rounded-lg text-xs transition-all"
                style={{ background: "#0a0e1a", color: "#475569", border: "1px solid #1e2d45" }}
              >
                Reset Servers
              </button>
            </div>
          </div>

          {/* Right: Servers */}
          <div className="lg:col-span-2 flex flex-col gap-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
              {servers.map((s) => (
                <ServerBox
                  key={s.id}
                  server={s}
                  active={activeServer === s.id}
                  color={info.color}
                  highlight={getHighlight(s)}
                />
              ))}
            </div>

            {/* Log */}
            <div
              className="rounded-xl border p-3 mt-1"
              style={{ background: "#0a0e1a", borderColor: "#1e2d45" }}
            >
              <div className="text-xs font-bold mb-2" style={{ color: "#475569" }}>
                ROUTING LOG
              </div>
              <div
                ref={logRef}
                className="flex flex-col gap-1 overflow-y-auto"
                style={{ maxHeight: "140px" }}
              >
                {log.length === 0 && (
                  <div className="text-xs" style={{ color: "#334155" }}>
                    Send a request to see routing decisions...
                  </div>
                )}
                {log.map((entry, i) => (
                  <div
                    key={i}
                    className="text-xs font-mono px-2 py-1 rounded"
                    style={{ background: `${entry.color}10`, color: entry.color }}
                  >
                    {entry.msg}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* Comparison table */}
        <div
          className="mt-6 rounded-xl border p-4"
          style={{ background: "#111827", borderColor: "#1e2d45" }}
        >
          <div className="text-xs font-bold mb-3" style={{ color: "#475569" }}>
            QUICK COMPARISON
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr style={{ color: "#475569" }}>
                  <th className="text-left py-1.5 pr-4 font-semibold">Method</th>
                  <th className="text-left py-1.5 pr-4 font-semibold">Considers</th>
                  <th className="text-left py-1.5 pr-4 font-semibold">Best for</th>
                  <th className="text-left py-1.5 font-semibold">Sticky?</th>
                </tr>
              </thead>
              <tbody>
                {[
                  {
                    name: "Round Robin",
                    color: "#38bdf8",
                    considers: "Nothing (pure cycle)",
                    bestFor: "Equal servers, stateless apps",
                    sticky: "No",
                  },
                  {
                    name: "Least Connections",
                    color: "#818cf8",
                    considers: "Active connections",
                    bestFor: "Long-lived connections (WebSocket)",
                    sticky: "No",
                  },
                  {
                    name: "IP Hash",
                    color: "#34d399",
                    considers: "Client IP",
                    bestFor: "Session persistence, caching",
                    sticky: "Yes",
                  },
                  {
                    name: "Least Response",
                    color: "#fb923c",
                    considers: "Response time",
                    bestFor: "Latency-sensitive APIs",
                    sticky: "No",
                  },
                ].map((row) => (
                  <tr
                    key={row.name}
                    className="border-t"
                    style={{ borderColor: "#1e2d45" }}
                  >
                    <td className="py-2 pr-4 font-semibold" style={{ color: row.color }}>
                      {row.name}
                    </td>
                    <td className="py-2 pr-4" style={{ color: "#94a3b8" }}>
                      {row.considers}
                    </td>
                    <td className="py-2 pr-4" style={{ color: "#94a3b8" }}>
                      {row.bestFor}
                    </td>
                    <td
                      className="py-2 font-bold"
                      style={{ color: row.sticky === "Yes" ? "#34d399" : "#475569" }}
                    >
                      {row.sticky}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Google Fonts */}
      <style>{`@import url('https://fonts.googleapis.com/css2?family=Space+Grotesk:wght@400;600;700&family=JetBrains+Mono:wght@400;600&display=swap');`}</style>
    </div>
  );
}
