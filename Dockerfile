FROM node:24-alpine
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY src ./src
COPY public ./public
COPY scripts ./scripts
ENV HOST=0.0.0.0 PORT=3000 DB_PATH=/app/data/app.sqlite
# DB 파일은 컨테이너를 다시 만들어도 남도록 볼륨으로 연결합니다: -v walk-data:/app/data
VOLUME ["/app/data"]
EXPOSE 3000
CMD ["node", "--no-warnings", "src/server.js"]
