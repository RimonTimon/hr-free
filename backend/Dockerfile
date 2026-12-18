FROM node:22-slim

# Install Python 3 + OCR tools (Tesseract & Poppler pdftoppm) for python_agents/*
RUN apt-get update \
  && apt-get install -y --no-install-recommends python3 ca-certificates tesseract-ocr poppler-utils \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY package*.json ./
RUN npm install --omit=dev --no-audit --no-fund

COPY . .

ENV NODE_ENV=production
EXPOSE 3000

CMD ["npm", "start"]
