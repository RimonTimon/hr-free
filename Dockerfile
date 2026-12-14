FROM node:22-slim

# Install Python 3 for backend/python_agents/*
RUN apt-get update \
  && apt-get install -y --no-install-recommends python3 ca-certificates \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Install Node dependencies first for better Docker layer caching
COPY package*.json ./
RUN npm install --no-audit --no-fund

# Copy project source and build frontend bundle into /app/dist
COPY . .
RUN npm run build

ENV NODE_ENV=production
EXPOSE 3000

CMD ["npm", "start"]
