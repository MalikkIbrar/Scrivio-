import { useState } from "react";
import { motion } from "framer-motion";
import { Eye, EyeOff, Save, Check, Brain, Users, Upload, Plug } from "lucide-react";
import { Button } from "@/components/ui/button";
import ConnectionBadge from "@/components/ConnectionBadge";
import { useResearchStore } from "@/hooks/useResearchStore";
import type { ApiKeyConfig } from "@/hooks/useResearchStore";

export default function SettingsPage() {
  const { apiKeys, updateApiKey, connectionStatus, sessionId, connectBackend, disconnectBackend, pushApiKeysToBackend } = useResearchStore();
  const [visibleKeys, setVisibleKeys] = useState<Set<string>>(new Set());
  const [saved, setSaved] = useState<Set<string>>(new Set());

  const toggleVisibility = (id: string) => {
    setVisibleKeys(prev => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  };

  const handleSave = (id: string) => {
    setSaved(prev => new Set(prev).add(id));
    setTimeout(() => setSaved(prev => { const n = new Set(prev); n.delete(id); return n; }), 2000);
  };

  const brainKeys = apiKeys.filter(k => k.agentGroup === "brain");
  const workerKeys = apiKeys.filter(k => k.agentGroup === "worker");

  const renderGroup = (title: string, icon: React.ReactNode, keys: ApiKeyConfig[]) => (
    <div className="mb-8">
      <div className="flex items-center gap-2 mb-4">
        {icon}
        <h2 className="font-display font-semibold text-lg text-foreground">{title}</h2>
      </div>
      <div className="space-y-3">
        {keys.map((key, i) => (
          <motion.div
            key={key.id}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: i * 0.05 }}
            className="bg-card border border-border rounded-lg p-4"
          >
            <div className="flex items-center justify-between mb-1">
              <label className="font-display text-sm font-medium text-foreground">{key.label}</label>
              <span className="text-[10px] font-mono text-muted-foreground px-2 py-0.5 rounded border border-border">
                {key.provider}
              </span>
            </div>
            <p className="text-xs text-muted-foreground mb-3">{key.description}</p>
            <div className="flex gap-2">
              <div className="flex-1 relative">
                <input
                  type={visibleKeys.has(key.id) ? "text" : "password"}
                  value={key.value}
                  onChange={e => updateApiKey(key.id, e.target.value)}
                  placeholder="Enter key..."
                  className="w-full bg-secondary border border-border rounded-md px-3 py-2 text-sm font-mono text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-ring"
                />
                <button
                  onClick={() => toggleVisibility(key.id)}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                >
                  {visibleKeys.has(key.id) ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              <Button variant="outline" size="sm" onClick={() => handleSave(key.id)} className="shrink-0">
                {saved.has(key.id) ? <Check className="w-4 h-4 text-primary" /> : <Save className="w-4 h-4" />}
              </Button>
            </div>
            {key.isSet && <p className="text-[10px] font-mono text-primary mt-2">✓ Configured</p>}
          </motion.div>
        ))}
      </div>
    </div>
  );

  return (
    <div className="max-w-2xl mx-auto p-6">
      <h1 className="font-display text-2xl font-bold text-foreground mb-1">Settings</h1>
      <p className="text-sm text-muted-foreground mb-6">Configure API keys for the Brain orchestrator and worker agents.</p>

      {/* Connection controls */}
      <div className="bg-card border border-border rounded-lg p-4 mb-8 flex items-center justify-between flex-wrap gap-3">
        <div className="flex items-center gap-3">
          <ConnectionBadge status={connectionStatus} sessionId={sessionId} />
          <span className="text-xs text-muted-foreground">
            {connectionStatus === "connected" ? `Backend: ${apiKeys.find(k => k.id === "backend-url")?.value || ""}` : "Not connected to backend"}
          </span>
        </div>
        <div className="flex gap-2">
          {connectionStatus === "connected" ? (
            <>
              <Button variant="outline" size="sm" onClick={pushApiKeysToBackend}>
                <Upload className="w-3.5 h-3.5 mr-1" /> Push Keys to Backend
              </Button>
              <Button variant="outline" size="sm" onClick={disconnectBackend}>
                Disconnect
              </Button>
            </>
          ) : (
            <Button variant="default" size="sm" onClick={connectBackend}>
              <Plug className="w-3.5 h-3.5 mr-1" /> Connect to Backend
            </Button>
          )}
        </div>
      </div>

      {renderGroup("Brain Agent", <Brain className="w-5 h-5 text-primary" />, brainKeys)}
      {renderGroup("Worker Agents", <Users className="w-5 h-5 text-accent" />, workerKeys)}

      <div className="bg-card border border-border rounded-lg p-4 mt-4">
        <h3 className="font-display font-semibold text-sm text-foreground mb-2">⚠️ Security Note</h3>
        <p className="text-xs text-muted-foreground">
          API keys are stored locally in your browser. Use "Push Keys to Backend" to sync them securely to your FastAPI server. For production, store secrets server-side only.
        </p>
      </div>
    </div>
  );
}
