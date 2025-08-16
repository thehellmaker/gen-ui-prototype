'use client';

// Import Stream Chat Provider and Stream Page
import { StreamChatProvider } from './stream-chat-provider';
import StreamPage from './stream-page';

export default function Page() {
  return (
    <StreamChatProvider>
      <StreamPage />
    </StreamChatProvider>
  );
}
