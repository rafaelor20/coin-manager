# Stage 1: Build the React application
FROM node:16-alpine AS builder

WORKDIR /app

# Install project dependencies
COPY package*.json .npmrc ./
RUN npm ci

# Copy source files and create production build
COPY . .
ARG REACT_APP_API_BASE_URL=/api
ENV REACT_APP_API_BASE_URL=$REACT_APP_API_BASE_URL
RUN npm run build

# Stage 2: Production runtime serving static assets with Nginx
FROM nginx:mainline-alpine

# Copy build artifacts and Nginx configuration
COPY --from=builder /app/build /var/www/html
COPY nginx.conf /etc/nginx/conf.d/default.conf

EXPOSE 80
