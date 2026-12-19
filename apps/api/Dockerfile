FROM python:3.12-slim
WORKDIR /api
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg \
    && rm -rf /var/lib/apt/lists/*
COPY . .
RUN pip install --no-cache-dir .
USER 65534
CMD ["uvicorn","app.main:app","--host","0.0.0.0","--port","8001","--workers","1","--ws-ping-interval","25","--ws-ping-timeout","10"]
