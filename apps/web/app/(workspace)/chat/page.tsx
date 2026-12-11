import { ChatWorkspacePage } from "@/components/chat-provider";

export default async function ChatPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  return <ChatWorkspacePage conversationId={typeof params["conversationId"] === "string" ? params["conversationId"] : ""} messageId={typeof params["messageId"] === "string" ? params["messageId"] : ""} />;
}
