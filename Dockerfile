FROM node:22-slim

WORKDIR /app

# Install dependencies (supports repo with or without package-lock.json)
COPY package.json ./
RUN npm install --no-audit --no-fund

# Copy application source and build Vite frontend bundle
COPY . .
RUN npm run build

ENV NODE_ENV=production
ENV PORT=8080
EXPOSE 8080

CMD ["npm", "start"]
