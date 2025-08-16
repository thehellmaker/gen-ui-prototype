// Example frontend code for integrating with GetStream.io WebSockets
// This example uses the Stream Chat JavaScript SDK

// Import the Stream Chat client
import { StreamChat } from 'stream-chat';

/**
 * Initialize the chat session with the AI assistant
 * @returns {Promise<Object>} Connection information
 */
async function initializeChat(userId = null) {
  // Generate a random user ID if not provided
  if (!userId) {
    userId = `user-${Math.random().toString(36).substring(2, 9)}`;
  }
  
  // Fetch initialization data from our API
  const response = await fetch(`/api/initialize?user_id=${userId}`);
  const data = await response.json();
  
  if (response.status !== 200) {
    throw new Error(`Failed to initialize: ${data.error}`);
  }
  
  return {
    user: data.user,
    token: data.token,
    channelId: data.channel.id,
    channelType: data.channel.type,
    apiKey: data.api_key,
  };
}

/**
 * Connect to GetStream.io chat
 * @param {Object} connectionInfo - Connection information from initializeChat
 * @returns {Object} - Connected client and channel
 */
async function connectToStreamChat(connectionInfo) {
  const { apiKey, user, token, channelId, channelType } = connectionInfo;
  
  // Initialize the Stream Chat client
  const client = StreamChat.getInstance(apiKey);
  
  // Connect the user with their token
  await client.connectUser(
    {
      id: user.id,
      name: user.name,
    },
    token
  );
  
  // Get the channel
  const channel = client.channel(channelType, channelId);
  
  // Watch the channel for new messages
  await channel.watch();
  
  return { client, channel };
}

/**
 * Send a message to the AI assistant
 * @param {Object} channel - Stream Chat channel object
 * @param {string} text - Message text to send
 * @returns {Promise<Object>} - Response from the API
 */
async function sendMessage(channel, text) {
  // First send the message to the channel
  const message = await channel.sendMessage({
    text: text,
    type: 'user-message',
  });
  
  // Then notify our API about the message to start processing
  const response = await fetch('/api/chat', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      user_id: channel.client.userID,
      channel_id: channel.id,
      messages: [{ 
        role: 'user', 
        parts: [{ type: 'text', text: text }] 
      }],
    }),
  });
  
  const data = await response.json();
  
  if (response.status !== 200) {
    throw new Error(`Failed to process message: ${data.error}`);
  }
  
  return data;
}

/**
 * Set up message listeners to receive responses
 * @param {Object} channel - Stream Chat channel object 
 * @param {Object} callbacks - Callback functions for different message types
 */
function setupMessageListeners(channel, callbacks = {}) {
  // Listen for new messages
  channel.on('message.new', event => {
    const message = event.message;
    
    // Handle different message types
    switch(message.type) {
      case 'user-message':
        // User's own messages
        if (callbacks.onUserMessage) callbacks.onUserMessage(message);
        break;
        
      case 'assistant-message':
        // AI assistant's final responses
        if (callbacks.onAssistantMessage) callbacks.onAssistantMessage(message);
        break;
        
      case 'tool-output':
        // Tool execution outputs (like flight status, stocks, etc.)
        if (callbacks.onToolOutput) callbacks.onToolOutput(message);
        break;
        
      case 'status-update':
        // Status updates (thinking, typing, etc.)
        if (callbacks.onStatusUpdate) callbacks.onStatusUpdate(message);
        break;
        
      case 'system-message':
        // System messages (errors, info, etc.)
        if (callbacks.onSystemMessage) callbacks.onSystemMessage(message);
        break;
        
      default:
        // Other message types
        if (callbacks.onOtherMessage) callbacks.onOtherMessage(message);
    }
  });
}

/**
 * Example usage of the chat integration
 */
async function startChat() {
  try {
    // Initialize the chat
    const connectionInfo = await initializeChat();
    
    // Connect to Stream Chat
    const { client, channel } = await connectToStreamChat(connectionInfo);
    
    // Set up message listeners
    setupMessageListeners(channel, {
      onAssistantMessage: (message) => {
        console.log('Assistant:', message.text);
        // Display the assistant's response in your UI
      },
      
      onToolOutput: (message) => {
        console.log('Tool Output:', message.tool_name);
        console.log(message.tool_output);
        
        // Handle specific tool outputs
        if (message.tool_name === 'showFlightStatus') {
          // Update flight status UI component
        } else if (message.tool_name === 'showStockInformation') {
          // Update stock chart UI component
        }
      },
      
      onStatusUpdate: (message) => {
        console.log('Status:', message.status, message.text);
        
        // Update UI based on status
        if (message.status === 'typing') {
          // Show typing indicator
        } else if (message.status === 'thinking') {
          // Show thinking indicator
        }
      }
    });
    
    // Example of sending a message
    const messageResponse = await sendMessage(channel, "What's the status of my flight to San Francisco?");
    console.log('Message sent, processing:', messageResponse.message_id);
    
    return { client, channel };
  } catch (error) {
    console.error('Chat error:', error);
  }
}

// Export the functions for use in your application
export { initializeChat, connectToStreamChat, sendMessage, setupMessageListeners, startChat };