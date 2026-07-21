#!/bin/bash
# Start both backend and frontend
# Usage: ./start.sh

cd "$(dirname "$0")"

echo "Starting backend on http://localhost:8000 ..."
cd backend
./venv/bin/python main.py &
BACKEND_PID=$!
cd ..

echo "Starting frontend on http://localhost:5173 ..."
cd client
npm run dev &
FRONTEND_PID=$!
cd ..

echo ""
echo "Backend PID: $BACKEND_PID"
echo "Frontend PID: $FRONTEND_PID"
echo ""
echo "Open http://localhost:5173 in your browser"
echo "Press Ctrl+C to stop both servers"

trap "kill $BACKEND_PID $FRONTEND_PID 2>/dev/null" EXIT
wait
