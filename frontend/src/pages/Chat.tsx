import ChatPanel from "@/components/ChatPanel";
import { useResearchStore } from "@/hooks/useResearchStore";

export default function Chat() {
  const { messages, isProcessing, sendMessage } = useResearchStore();

  return (
    <div className="h-[calc(100vh-4rem)]">
      <ChatPanel messages={messages} isProcessing={isProcessing} onSend={sendMessage} />
    </div>
  );
}
