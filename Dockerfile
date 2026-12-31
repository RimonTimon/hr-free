FROM node:22-slim

# Install Python 3 + OCR tools (Tesseract & Poppler pdftoppm) for backend/python_agents/*
RUN apt-get update \
  && apt-get install -y --no-install-recommends python3 ca-certificates tesseract-ocr poppler-utils \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Install Node dependencies first for better Docker layer caching
COPY package*.json ./
RUN npm install --include=dev --no-audit --no-fund

# Copy project source and build frontend bundle into /app/dist
COPY . .
ARG VITE_SUPER_ADMIN_EMAIL=mdrimon01889@gmail.com
ARG VITE_TURNSTILE_SITE_KEY=""
ARG VITE_API_BASE_URL=""
ENV VITE_SUPER_ADMIN_EMAIL=$VITE_SUPER_ADMIN_EMAIL
ENV VITE_TURNSTILE_SITE_KEY=$VITE_TURNSTILE_SITE_KEY
ENV VITE_API_BASE_URL=$VITE_API_BASE_URL
RUN npm run build

ENV NODE_ENV=production
EXPOSE 3000

CMD ["npm", "start"]
