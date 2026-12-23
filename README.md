# CaterPro Server

Express.js REST API for CaterPro, a catering service management platform.

**Live API:** https://caterpro-server-taupe.vercel.app
**Client repository:** https://github.com/noiriba21/caterpro-client

## Highlights

- JWT verification with the BetterAuth JWKS endpoint and role middleware (admin, manager, customer)
- Ownership checks so users can only access their own bookings and packages
- Server-side price calculation and validation for every booking
- Stripe checkout for completed bookings only, with server-side verification and a unique index that blocks double payments
- MongoDB aggregation pipelines for statistics
- Gemini-powered package assistant grounded in real package data

## npm packages

express, cors, dotenv, mongodb, jose, stripe, nodemon (dev)

## Environment variables

```
PORT=
MONGODB_URI=
DB_NAME=
CLIENT_URL=
STRIPE_SECRET_KEY=
GEMINI_API_KEY=
GEMINI_MODEL=   
```

## Run locally

```
npm install
npm run dev
```