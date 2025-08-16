'use client';

import { useEffect, useState } from 'react';
import {
  Conversation,
  ConversationContent,
  ConversationScrollButton,
} from '@/components/ai-elements/conversation';
import { Message as BaseMessage, MessageContent } from '@/components/ai-elements/message';
import { cn } from '@/lib/utils';

// Custom Message component that supports the 'thinking' role
const Message = ({ className, from, ...props }: {
  className?: string;
  from: 'user' | 'assistant' | 'system' | 'thinking';
  children: React.ReactNode;
}) => (
  <BaseMessage
    className={className}
    from={from === 'thinking' ? 'system' : from} // Map 'thinking' to 'system'
    {...props}
  />
);
import {
  PromptInput,
  PromptInputSubmit,
  PromptInputTextarea,
  PromptInputToolbar,
  PromptInputTools,
} from '@/components/ai-elements/prompt-input';
import { Response } from '@/components/ai-elements/response';
import { Suggestion, Suggestions } from '@/components/ai-elements/suggestion';
import { ToolRenderer } from '@/components/tools/tool-renderer';
import { Thinking } from '@/components/ai-elements/thinking';
import { useStreamChat } from './stream-chat-provider';
import { Reasoning, ReasoningContent, ReasoningTrigger } from '@/components/ai-elements/reasoning';

// Message type definitions
interface MessageData {
  id: string;
  text: string;
  type: string;
  custom_type?: string;  // Added for GetStream custom types
  user: {
    id: string;
    name: string;
  };
  created_at: string;
  updated_at: string;
  status?: string;
  tool_name?: string;
  tool_output?: any;
}

interface UIMessagePart {
  type: string;
  text?: string;
  status?: string;
  data?: any;
  tool?: {
    name: string;
    input: any;
    output: any;
  };
}

interface UIMessage {
  id: string;
  role: 'user' | 'assistant' | 'system' | 'thinking';
  parts: UIMessagePart[];
  createdAt: Date;
}

type DisplayMessage = UIMessage | ThinkingGroup;

interface ThinkingGroup {
  id: string;
  isThinkingGroup: true;
  messages: UIMessage[];
}

// Define chat states for our state machine
export type ChatStatus = 
  | 'idle'        // Ready to accept new input
  | 'sending'     // User message is being sent
  | 'thinking'    // AI is processing the message
  | 'streaming'   // AI is generating a response
  | 'error';      // Error state

export default function StreamPage() {
  const [input, setInput] = useState('');
  const [messages, setMessages] = useState<UIMessage[]>([]);
  const [status, setStatus] = useState<ChatStatus>('idle');
  const { client, channel, isConnecting, connectionError, initialize, sendMessage } = useStreamChat();
  const [isInitialized, setIsInitialized] = useState(false);


  console.log('🔍 StreamPage: status', status);

  // Initialize the chat connection
  // Track when client and channel are available
  useEffect(() => {
    if (client && channel && !isInitialized && !isConnecting) {
      console.log('🔍 StreamPage: Client and channel are available, setting isInitialized');
      setIsInitialized(true);
    }
  }, [client, channel, isInitialized, isConnecting]);
  
  // Handle initial initialization
  useEffect(() => {
    // Flag to track if component is mounted
    const isMounted = { current: true };
    
    const initChat = async () => {
      console.log('🔍 StreamPage: Starting chat initialization');
      try {
        await initialize();
        console.log('🔍 StreamPage: Initialization succeeded');
        // We'll let the effect above handle the isInitialized state once client and channel are ready
      } catch (error) {
        console.error('🔍 StreamPage: Failed to initialize chat:', error);
      }
    };

    if (!client && !isConnecting) {
      console.log('🔍 StreamPage: No client and not connecting, starting initialization');
      initChat();
    }
    
    return () => {
      isMounted.current = false;
    };
  }, [initialize, isConnecting, client]);

  // Set up message listeners
  useEffect(() => {
    if (!channel) {
      console.log('🔍 StreamPage: No channel available yet, skipping message listener setup');
      return;
    }
    
    console.log('🔍 StreamPage: Setting up message listeners on channel:', channel.id);

    // Convert GetStream message to UI message format
    const convertMessage = (message: MessageData): UIMessage | null => {
      console.log('🔍 StreamPage: Converting message:', message);
      
      // Handle system status messages
      // In GetStream, we use valid type 'system' with custom_type 'status-update'
      if (message.type === 'system' && message.custom_type === 'status-update') {
        console.log('🔍 StreamPage: Status update message:', message.status);
        
        // Update chat state based on status messages from backend
        switch (message.status) {
          case 'thinking':
            setStatus('thinking');
            break;
          case 'typing':
            setStatus('streaming');
            break;
          case 'tool_start':
            setStatus('thinking');
            break;
          case 'tool_complete':
            setStatus('thinking');
            break;
          case 'completed':
            setStatus('idle');
            break;
          default:
            console.log('🔍 StreamPage: Unknown status:', message.status);
        }
        
        // Add all thinking messages directly to the message list
        // We'll group them during rendering
        if (message.status === 'thinking' || message.status === 'typing' || 
            message.status === 'tool_start' || message.status === 'tool_complete') {
          
          const thinkingMessage: UIMessage = {
            id: `thinking-${Date.now()}`,
            role: 'thinking',
            parts: [{
              type: 'thinking', 
              text: message.text,
              status: message.status  // Store the status to help with grouping
            }],
            createdAt: new Date()
          };
          
          setMessages(prev => [...prev, thinkingMessage]);
        }
        
        return null;
      }

      let role: 'user' | 'assistant' | 'system' = 'system';
      if (message.user.id === client?.userID) {
        role = 'user';
      } else if (message.custom_type === 'assistant-message') {
        role = 'assistant';
      }

      const parts: UIMessagePart[] = [];
      
      // Add text part
      if (message.text) {
        parts.push({
          type: 'text',
          text: message.text,
        });
      }
      
      // Add tool output if present
      // In GetStream, we use valid type 'system' with custom_type 'tool-output'
      if (message.custom_type === 'tool-output' && message.tool_output) {
        parts.push({
          type: `tool-${message.tool_name}`,
          data: message.tool_output,
        });
      }
      
      return {
        id: message.id,
        role,
        parts,
        createdAt: new Date(message.created_at),
      };
    };

    // Function to handle new messages
    const handleNewMessage = (event: any) => {
      const message = event.message as MessageData;
      console.log('🔍 StreamPage: New message received:', {
        id: message.id,
        text: message.text?.substring(0, 50) + (message.text?.length > 50 ? '...' : ''),
        type: message.type,
        custom_type: message.custom_type,
        user_id: message.user?.id,
        status: message.status
      });
      
      // Handle user message state transitions
      if (message.user.id === client?.userID) {
        console.log('🔍 StreamPage: Detected message from current user');
        
        // Update state when user message is received
        if (status === 'sending') {
          setStatus('thinking');
        }
      }
      
      const uiMessage = convertMessage(message);
      
      if (uiMessage) {
        console.log('🔍 StreamPage: Adding message to UI:', {
          id: uiMessage.id,
          role: uiMessage.role,
          parts_count: uiMessage.parts.length
        });
        
        // Add to messages list
        setMessages(prev => [...prev, uiMessage]);
      } else {
        console.log('🔍 StreamPage: Message skipped (not added to UI)');
      }
    };

    // Listen for new messages
    channel.on('message.new', handleNewMessage);

    // Cleanup function
    return () => {
      channel.off('message.new', handleNewMessage);
    };
  }, [channel, client]);

  // Handle form submission
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = input.trim();
    if (!text || !channel) return;
    
    try {
      // Transition to sending state
      setStatus('sending');
      
      // Clear input field
      setInput('');
      
      // Add user message directly to UI for immediate feedback
      const userMessage: UIMessage = {
        id: `local-${Date.now()}`,
        role: 'user',
        parts: [{ type: 'text', text }],
        createdAt: new Date()
      };
      setMessages(prev => [...prev, userMessage]);
      
      // Send the message to the backend
      await sendMessage(text);
      
      // If we get here without errors, wait for state transitions via messages
    } catch (error) {
      console.error('Error sending message:', error);
      setStatus('error');
    }
  };

  // Handle suggestion clicks
  const handleSuggestionClick = async (suggestion: string) => {
    if (!channel || status !== 'idle') return;
    
    try {
      // Transition to sending state
      setStatus('sending');
      
      // Add suggestion message directly to UI for immediate feedback
      const userMessage: UIMessage = {
        id: `local-${Date.now()}`,
        role: 'user',
        parts: [{ type: 'text', text: suggestion }],
        createdAt: new Date()
      };
      setMessages(prev => [...prev, userMessage]);
      
      // Send the message to the backend
      await sendMessage(suggestion);
    } catch (error) {
      console.error('Error sending suggestion:', error);
      setStatus('error');
    }
  };

  // Show loading state if not connected yet
  if (!isInitialized || isConnecting) {
    console.log('🔍 StreamPage: Rendering loading state. isInitialized:', isInitialized, 'isConnecting:', isConnecting, 'client:', !!client, 'channel:', !!channel);
    
    return (
      <div className="w-full mx-auto p-6 flex items-center justify-center h-screen">
        <div className="flex flex-col items-center">
          <div className="animate-spin rounded-full h-16 w-16 border-t-2 border-b-2 border-yellow-500"></div>
          <p className="mt-4 text-xl">Connecting to chat...</p>
          <p className="mt-2 text-sm text-gray-500">
            {isConnecting ? 'Initializing connection...' : 
             !client ? 'Waiting for client...' : 
             !channel ? 'Waiting for channel...' : 
             !isInitialized ? 'Finalizing setup...' : 'Almost there...'}
          </p>
          {/* Add a button to retry initialization */}
          <button 
            onClick={() => initialize()}
            className="mt-4 px-4 py-2 bg-yellow-100 hover:bg-yellow-200 rounded-md text-yellow-800"
          >
            Retry Connection
          </button>
        </div>
      </div>
    );
  }

  // Show error state if connection failed
  if (connectionError) {
    return (
      <div className="w-full mx-auto p-6 flex items-center justify-center h-screen">
        <div className="bg-red-50 border border-red-200 rounded-lg p-6 max-w-md">
          <h3 className="text-lg font-semibold text-red-800">Connection Error</h3>
          <p className="mt-2 text-red-700">{connectionError.message}</p>
          <button 
            className="mt-4 px-4 py-2 bg-red-100 hover:bg-red-200 rounded-md text-red-800"
            onClick={() => initialize()}
          >
            Retry Connection
          </button>
        </div>
      </div>
    );
  }

  // Main chat UI
  return (
    <div className="w-full mx-auto p-6 relative size-full h-screen">
      <div className="flex flex-col h-full">
        <Conversation className="h-full">
          <ConversationContent>
            {/* Process messages for display, grouping thinking messages */}
            {(() => {
              // Group thinking messages together
              const displayMessages: DisplayMessage[] = [];
              let currentThinkingGroup: UIMessage[] = [];
              
              // Process messages for display, grouping thinking messages
              messages.forEach((message) => {
                if (message.role === 'thinking') {
                  // Add to thinking group
                  currentThinkingGroup.push(message);
                } else {
                  // If we have thinking messages, add the group first
                  if (currentThinkingGroup.length > 0) {
                    displayMessages.push({
                      id: `thinking-group-${Date.now()}-${displayMessages.length}`,
                      isThinkingGroup: true,
                      messages: [...currentThinkingGroup]
                    });
                    currentThinkingGroup = [];
                  }
                  // Add the regular message
                  displayMessages.push(message);
                }
              });
              
              // Add any remaining thinking group
              if (currentThinkingGroup.length > 0) {
                displayMessages.push({
                  id: `thinking-group-${Date.now()}-${displayMessages.length}`,
                  isThinkingGroup: true,
                  messages: [...currentThinkingGroup]
                });
              }
              
              return displayMessages.map((item) => {
                // Handle thinking groups
                if ('isThinkingGroup' in item) {
                  return (
                    <div key={item.id} className="my-4">
                      <Message from="system">
                        <div className="flex flex-col gap-2 bg-amber-50 dark:bg-amber-950/30 p-3 rounded-lg border border-amber-200 dark:border-amber-800/30">
                          <div className="flex items-center justify-between text-sm text-amber-800 dark:text-amber-200 font-medium">
                            <div className="flex items-center gap-2">
                              <span className={`text-amber-500 dark:text-amber-400 ${status === 'thinking' || status === 'sending' || status === 'streaming' ? 'animate-pulse' : ''}`}>🧠</span>
                              <span>Thinking process:</span>
                            </div>
                            {status === 'idle' && <span className="text-xs text-green-600 dark:text-green-400">✓ Complete</span>}
                          </div>
                          {item.messages.map((thinkingMsg, idx) => (
                            <div key={idx} className="text-xs text-amber-700 dark:text-amber-300 pl-6">
                              • {thinkingMsg.parts[0].text}
                            </div>
                          ))}
                        </div>
                      </Message>
                    </div>
                  );
                }
                
                // Handle regular messages
                return (
                  <div key={item.id}>
                    <Message from={item.role === 'thinking' ? 'system' : item.role}>
                      <div className="flex flex-col gap-4">
                        {item.parts.map((part, i) => {
                      switch (part.type) {
                        case 'text':
                          return (
                            <MessageContent key={`${item.id}-${i}`}>
                              <Response>{part.text}</Response>
                            </MessageContent>
                          );

                        case 'thinking':
                          return (
                            <MessageContent key={`${item.id}-${i}`}>
                              <div className="flex items-center gap-2 text-sm text-muted-foreground italic">
                                <span className="animate-pulse">🧠</span>
                                <span>{part.text}</span>
                              </div>
                            </MessageContent>
                          );

                        case 'reasoning':
                          if (!part.text) return null;
                          return (
                            <Reasoning
                              key={`${item.id}-${i}`}
                              isStreaming={status === 'streaming' || status === 'thinking'}
                            >
                              <ReasoningTrigger />
                              <ReasoningContent>{part.text}</ReasoningContent>
                            </Reasoning>
                          );

                        default:
                          if (part.type.startsWith('tool-')) {
                            return (
                              <ToolRenderer
                                key={`${item.id}-${i}`}
                                part={part}
                                messageId={item.id}
                                index={i}
                              />
                            );
                          }
                          return null;
                      }
                    })}
                  </div>
                </Message>
              </div>
                );
              });
            })()}
            {/* Only show the thinking indicator when no thinking group is displayed */}
            {(status === 'thinking' || status === 'sending' || status === 'streaming') && 
             !messages.some(msg => msg.role === 'thinking') && (
              <div className="my-4">
                <Message from="system">
                  <div className="flex items-center gap-2">
                    <span className="inline-flex text-amber-500 text-lg animate-pulse">🧠</span>
                    <div className="flex items-center">
                      <span>AI is thinking</span>
                      <span className="inline-flex w-4 overflow-hidden">
                        <span className="animate-[bounce_1s_infinite_500ms]">.</span>
                        <span className="animate-[bounce_1s_infinite_700ms]">.</span>
                        <span className="animate-[bounce_1s_infinite_900ms]">.</span>
                      </span>
                    </div>
                  </div>
                </Message>
              </div>
            )}
          </ConversationContent>
          <ConversationScrollButton />
        </Conversation>

        <Suggestions>
          <Suggestion
            suggestion="What is the status of my flight to San Francisco?"
            onClick={() => handleSuggestionClick("What is the status of my flight to San Francisco?")}
            disabled={status !== 'idle'}
          />
          <Suggestion
            suggestion="How has Apple performed in the last 9 months?"
            onClick={() => handleSuggestionClick("How has Apple performed in the last 9 months?")}
            disabled={status !== 'idle'}
          />
          <Suggestion
            suggestion="Start vendor onboarding for Acme Inc. in consulting"
            onClick={() => handleSuggestionClick("Start vendor onboarding for Acme Inc. in consulting")}
            disabled={status !== 'idle'}
          />
        </Suggestions>

        <PromptInput onSubmit={handleSubmit} className="mt-4">
          <PromptInputTextarea
            onChange={(e) => setInput(e.target.value)}
            value={input}
            disabled={status !== 'idle' && status !== 'error'}
            placeholder={status === 'error' ? 'An error occurred. Try again.' : 'Type a message...'}
          />
          <PromptInputToolbar>
            <PromptInputTools />
            <PromptInputSubmit
              disabled={!input || (status !== 'idle' && status !== 'error')}
              status={status}
              className="bg-yellow-500"
            />
          </PromptInputToolbar>
        </PromptInput>
      </div>
    </div>
  );
}