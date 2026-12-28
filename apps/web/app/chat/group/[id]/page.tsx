import { ChatView } from '@/components/chat-view';

export default async function GroupChatDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <ChatView groupId={id} />;
}
