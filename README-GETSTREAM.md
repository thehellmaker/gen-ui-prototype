# GetStream.io WebSocket Integration for AI Assistant

This document explains how the AI Assistant has been migrated from Server-Sent Events (SSE) to use GetStream.io WebSockets for real-time communication.

## Architecture Overview

The new architecture leverages GetStream.io's WebSocket capabilities for real-time communication between the client and AI assistant, eliminating the need for a persistent HTTP connection.

![Architecture Diagram](https://i.imgur.com/UdIDkKB.png)

### Key Components

1. **FastAPI Backend**: Handles initial requests and manages the asynchronous processing of AI responses.
2. **GetStream.io**: Provides WebSocket communication and message persistence.
3. **LangChain**: Manages the AI model interactions, tool usage, and response generation.
4. **Frontend Client**: Connects directly to GetStream.io for real-time communication while also making API requests to initiate processing.

## Flow Overview

1. The frontend initializes a connection via `/api/initialize` to get GetStream.io credentials
2. The frontend connects directly to GetStream.io using the returned credentials
3. When a user sends a message:
   - The message is sent directly to GetStream.io
   - A request is made to `/api/chat` to trigger processing
   - The backend processes the message asynchronously
   - Responses are sent via GetStream.io's WebSockets
4. All subsequent updates (thinking, tool usage, final response) come via GetStream.io

## Advantages of the New Architecture

- **Persistent Connection**: WebSocket connections are more stable for long-running interactions
- **Message History**: GetStream.io automatically maintains message history
- **Offline Support**: Messages are stored when offline and synchronized when reconnected
- **Scalability**: WebSockets are more scalable than long-held HTTP connections
- **Additional Features**: GetStream.io provides typing indicators, read receipts, and more

## API Endpoints

### GET `/api/initialize`

Initializes a new chat session with GetStream.io.

**Query Parameters:**
- `user_id` (optional): User ID, defaults to "default-user"

**Response:**
```json
{
  "user": {
    "id": "user-id",
    "name": "User Name"
  },
  "token": "stream-token",
  "channel": {
    "id": "ai-assistant",
    "type": "messaging"
  },
  "api_key": "stream-api-key"
}
```

### POST `/api/chat`

Initiates message processing by the AI assistant. The actual message content should already have been sent to GetStream.io.

**Request Body:**
```json
{
  "user_id": "user-id",
  "channel_id": "ai-assistant",
  "messages": [
    {
      "role": "user",
      "parts": [
        {
          "type": "text",
          "text": "What's the status of my flight to San Francisco?"
        }
      ]
    }
  ]
}
```

**Response:**
```json
{
  "status": "processing",
  "message_id": "msg_1234567890",
  "channel_id": "ai-assistant",
  "channel_type": "messaging",
  "connection_info": {
    "api_key": "stream-api-key",
    "user_id": "user-id",
    "token": "stream-token"
  }
}
```

### GET `/api/messages/{channel_id}`

Retrieves message history from a GetStream.io channel.

**Path Parameters:**
- `channel_id`: ID of the channel to retrieve messages from

**Query Parameters:**
- `limit` (optional): Maximum number of messages to retrieve, defaults to 50

**Response:**
```json
{
  "messages": [
    {
      "id": "message-id",
      "text": "Hello!",
      "user": {
        "id": "user-id",
        "name": "User Name"
      },
      "created_at": "2023-01-01T00:00:00.000Z",
      "type": "user-message"
    }
  ],
  "channel": {
    "id": "ai-assistant",
    "type": "messaging"
  }
}
```

## Message Types

The system uses different message types through GetStream.io to represent different kinds of messages:

1. **user-message**: Messages from the user
2. **assistant-message**: Responses from the AI assistant
3. **tool-output**: Results from tool executions (e.g., flight status, stock info)
4. **status-update**: System status updates with types:
   - `thinking`: AI is processing the message
   - `typing`: AI is generating a response
   - `tool_start`: AI is starting to use a tool
   - `tool_complete`: AI has completed using a tool
   - `completed`: AI has finished processing the message
5. **system-message**: Error messages or system notifications

## Frontend Integration

A JavaScript example for frontend integration is provided in `frontend-example.js`, which demonstrates:

1. Initializing a connection to GetStream.io
2. Sending messages to the AI assistant
3. Setting up listeners for different types of messages
4. Handling tool outputs and status updates

## Environment Setup

To use this integration, you need to configure the following environment variables:

```
STREAM_API_KEY=your_getstream_api_key
STREAM_API_SECRET=your_getstream_api_secret
```

## Getting Started

1. Sign up for a GetStream.io account at https://getstream.io/
2. Create a new application and obtain API key and secret
3. Configure environment variables
4. Install the GetStream.io SDK with `pip install stream-chat`
5. Update your frontend to connect via WebSockets using the Stream Chat JavaScript SDK