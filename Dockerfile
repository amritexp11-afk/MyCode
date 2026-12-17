FROM python:3.12-alpine

RUN apk add --no-cache nginx

# Nginx routing config
COPY nginx.conf /etc/nginx/http.d/default.conf

# Static frontend files
COPY Htmls/ /usr/share/nginx/html/
COPY assets/ /usr/share/nginx/html/assets/
COPY Htmls/Home.html /usr/share/nginx/html/index.html

# Backend Python servers
WORKDIR /app
COPY PlayerPresenceServer.py /app/PlayerPresenceServer.py
COPY AuthServer.py /app/AuthServer.py

EXPOSE 80

CMD ["sh", "-c", "python /app/PlayerPresenceServer.py --host 127.0.0.1 --port 5000 & python /app/AuthServer.py --host 127.0.0.1 --port 5001 & nginx -g 'daemon off;'"]