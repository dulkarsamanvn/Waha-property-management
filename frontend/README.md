# Waha Residences ERP: frontend

React 19 + TypeScript + Vite single-page app. Setup, architecture and deployment are in the [main README](../README.md).

```bash
npm install
cp .env.example .env   # VITE_API_URL=/api (Vite forwards /api to localhost:8000)
npm run dev            # http://localhost:5173
npm run build          # type-check and production build into dist/
```

In production, `vercel.json` forwards `/api/*` to the Django API, so the app and the API share one origin.
