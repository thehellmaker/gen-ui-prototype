'use client';

import React, { createContext, useContext, useState, useEffect, ReactNode } from 'react';
import { StreamChat, Channel, ConnectionChangeEvent } from 'stream-chat';
import { useRouter } from 'next/navigation';

// Define types for our context
interface StreamChatContextType {
  client: StreamChat | null;
  channel: Channel | null;
  isConnecting: boolean;
  isReconnecting: boolean;
  connectionError: Error | null;
  initialize: (userId?: string) => Promise<{client: StreamChat; channel: Channel;} | void>;
  sendMessage: (text: string) => Promise<any>;
}

// Create the context
const StreamChatContext = createContext<StreamChatContextType>({
  client: null,
  channel: null,
  isConnecting: false,
  isReconnecting: false,
  connectionError: null,
  initialize: async () => {},
  sendMessage: async () => {},
});

// Create a provider component
export function StreamChatProvider({ children }: { children: ReactNode }) {
  const [client, setClient] = useState<StreamChat | null>(null);
  const [channel, setChannel] = useState<Channel | null>(null);
  const [isConnecting, setIsConnecting] = useState(false);
  const [isReconnecting, setIsReconnecting] = useState(false);
  const [connectionError, setConnectionError] = useState<Error | null>(null);
  const router = useRouter();

  // Handle connection state changes
  const handleConnectionChange = (event: ConnectionChangeEvent) => {
    if (event.online) {
      setIsReconnecting(false);
      setConnectionError(null);
    } else {
      setIsReconnecting(true);
    }
  };

  // Initialize the chat client
  const initialize = async (userId: string = `user-${Math.random().toString(36).substring(2, 9)}`) => {
    console.log('🔍 Initialize called with user ID:', userId);
    try {
      setIsConnecting(true);
      setConnectionError(null);
      
      // Disconnect existing client if any
      if (client) {
        console.log('🔍 Disconnecting existing client');
        await client.disconnectUser();
        setClient(null);
        setChannel(null);
      }
      console.log('🔍 Client disconnected or no previous client');
      
      // Fetch initialization data from our Next.js API endpoint
      // This will proxy the request to the FastAPI backend
      console.log('🔍 Fetching from /api/initialize');
      const response = await fetch(`/api/initialize?user_id=${userId}`);
      console.log('🔍 API response status:', response.status);
      
      if (!response.ok) {
        const errorData = await response.json();
        console.error('🔍 API error:', errorData);
        throw new Error(`Failed to initialize chat: ${errorData.error || response.statusText}`);
      }
      
      const data = await response.json();
      console.log('🔍 API response data:', JSON.stringify(data, null, 2));
      
      // Initialize StreamChat client using the API key from the response
      // We get this from the backend for security, rather than storing it in frontend env vars
      console.log('🔍 Creating StreamChat client with API key:', data.api_key);
      const chatClient = StreamChat.getInstance(data.api_key, { logger: (type, msg, level) => {
        console.log(`🔍 Stream Client [${level}] ${type}: ${msg}`);
      }});
      
      // Setup connection change listener
      console.log('🔍 Setting up connection change listener');
      chatClient.on('connection.changed', handleConnectionChange);
      
      // Connect the user
      console.log('🔍 Connecting user:', data.user.id);
      try {
        await chatClient.connectUser(
          {
            id: data.user.id,
            name: data.user.name,
            role: 'admin' // Add explicit role for testing
          },
          data.token
        );
        console.log('🔍 User connected successfully');
      } catch (connectError) {
        console.error('🔍 Error connecting user:', connectError);
        throw connectError;
      }
      
      // Create or get the channel
      console.log('🔍 Creating channel:', data.channel.type, data.channel.id);
      let chatChannel = chatClient.channel(data.channel.type, data.channel.id);
      
      try {
        // Watch the channel for new messages
        console.log('🔍 Watching channel...');
        try {
          await chatChannel.watch();
          console.log('🔍 Channel watched successfully');
        } catch (watchError) {
          console.error('🔍 Error watching channel:', watchError);
          // If we can't watch, try to query the channel first
          console.log('🔍 Querying channel...');
          await chatChannel.query();
          console.log('🔍 Channel query successful');
        }
      } catch (channelError) {
        console.error('🔍 Error with channel operations:', channelError);
        // Last resort - try to create a new channel with minimal data
        console.log('🔍 Attempting to create basic channel as last resort...');
        try {
          // Create a very basic channel with minimal options
          const basicChannel = chatClient.channel(
            'messaging', 
            `ai-assistant-${Date.now()}`,
            {
              name: 'AI Assistant Chat',
              members: [data.user.id]
            }
          );
          await basicChannel.create();
          console.log('🔍 Basic channel created successfully');
          // Use this channel instead
          chatChannel = basicChannel;
        } catch (createError) {
          console.error('🔍 Fatal error creating basic channel:', createError);
          throw new Error('Could not establish a working chat channel');
        }
      }
      
      // Update state
      console.log('🔍 Updating state with client and channel');
      setClient(chatClient);
      setChannel(chatChannel);
      setIsConnecting(false);
      console.log('🔍 Initialization complete');
      
      return {
        client: chatClient,
        channel: chatChannel,
      };
    } catch (error) {
      console.error('🔍 Initialization error:', error);
      const errorMessage = error instanceof Error ? error.message : 'Failed to initialize chat';
      console.error('🔍 Error message:', errorMessage);
      setConnectionError(error instanceof Error ? error : new Error(errorMessage));
      setIsConnecting(false);
      throw error;
    }
  };

  // Send a message
  const sendMessage = async (text: string) => {
    if (!client || !channel) {
      throw new Error('Chat not initialized');
    }

    try {
      // Note: We don't need to send the message to the channel directly
      // as we're adding it to the UI manually in stream-page.tsx
      // and this prevents duplicate messages
      
      // Then notify our Next.js API endpoint to process the message
      // This will proxy the request to the FastAPI backend
      const response = await fetch('/api/chat', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          user_id: client.userID,
          channel_id: channel.id,
          messages: [{ 
            role: 'user', 
            parts: [{ type: 'text', text }] 
          }],
        }),
      });
      
      if (!response.ok) {
        const errorData = await response.json();
        throw new Error(`Failed to process message: ${errorData.error || response.statusText}`);
      }
      
      return await response.json();
    } catch (error) {
      console.error('Error sending message:', error);
      throw error;
    }
  };

  // Clean up when the component unmounts
  useEffect(() => {
    // Debug check to see when client and channel are set
    if (client && channel) {
      console.log('🔍 StreamChatProvider: Both client and channel are now set');
      console.log('🔍 StreamChatProvider: Client user ID:', client.userID);
      console.log('🔍 StreamChatProvider: Channel ID:', channel.id);
      console.log('🔍 StreamChatProvider: Channel type:', channel.type);
    }
    
    return () => {
      if (client) {
        console.log('🔍 StreamChatProvider: Cleanup - disconnecting user');
        client.disconnectUser().then(() => {
          console.log('🔍 StreamChatProvider: User disconnected successfully');
        }).catch(error => {
          console.error('🔍 StreamChatProvider: Error disconnecting user:', error);
        });
        setClient(null);
        setChannel(null);
      }
    };
  }, [client, channel]);

  return (
    <StreamChatContext.Provider
      value={{
        client,
        channel,
        isConnecting,
        isReconnecting,
        connectionError,
        initialize,
        sendMessage,
      }}
    >
      {children}
    </StreamChatContext.Provider>
  );
}

// Create a custom hook to use the chat context
export function useStreamChat() {
  return useContext(StreamChatContext);
}