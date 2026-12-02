FROM node:22-alpine
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
RUN mkdir /app/student && chown node:node /app/student
COPY app.js start.js ./
ENV PORT=4000
EXPOSE 4000
USER node
CMD ["node", "start.js"]
