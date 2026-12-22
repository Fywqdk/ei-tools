FROM python:3.13-slim
WORKDIR /app
COPY server.py index.html ./
COPY shared shared
COPY contracts contracts
COPY materials materials
COPY soul-eggs soul-eggs
ENV HOST=0.0.0.0 PORT=8000 PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1
USER 65534:65534
EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=5s CMD ["python3", "-c", "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/healthz', timeout=4)"]
CMD ["python3", "server.py"]
