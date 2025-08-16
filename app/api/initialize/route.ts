import { NextRequest, NextResponse } from 'next/server';

export async function GET(request: NextRequest) {
  const searchParams = request.nextUrl.searchParams;
  const userId = searchParams.get('user_id') || 'default-user';
  
  console.log('🔍 Next.js /api/initialize called with user_id:', userId);
  
  try {
    // Forward the request to our FastAPI backend
    console.log('🔍 Next.js: Forwarding request to FastAPI backend');
    const response = await fetch(`http://localhost:8000/api/initialize?user_id=${userId}`, {
      method: 'GET',
      headers: {
        'Content-Type': 'application/json',
      },
    });
    
    console.log('🔍 Next.js: FastAPI response status:', response.status);
    
    if (!response.ok) {
      const errorData = await response.json();
      console.error('🔍 Next.js: FastAPI error:', errorData);
      return NextResponse.json(
        { error: errorData.error || 'Failed to initialize chat' },
        { status: response.status }
      );
    }
    
    // Return the response from the backend
    const data = await response.json();
    console.log('🔍 Next.js: FastAPI data received:', JSON.stringify(data, null, 2));
    
    // Check if we have all the required fields
    const requiredFields = ['api_key', 'token', 'user', 'channel'];
    const missingFields = requiredFields.filter(field => !data[field]);
    
    if (missingFields.length > 0) {
      console.error('🔍 Next.js: Missing required fields in API response:', missingFields);
      return NextResponse.json(
        { error: `Missing required fields in API response: ${missingFields.join(', ')}` },
        { status: 500 }
      );
    }
    
    // Add a fake delay to make sure we can see all logs
    // await new Promise(resolve => setTimeout(resolve, 1000));
    
    console.log('🔍 Next.js: Returning data to client');
    return NextResponse.json(data);
  } catch (error) {
    console.error('🔍 Next.js: Error initializing chat:', error);
    return NextResponse.json(
      { error: 'Failed to connect to chat server' },
      { status: 500 }
    );
  }
}