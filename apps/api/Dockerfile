FROM python:3.12-slim
WORKDIR /api
COPY . .
RUN pip install --no-cache-dir .
USER 65534
CMD ["uvicorn","app.main:app","--host","0.0.0.0","--port","8001","--workers","1","--ws-ping-interval","25","--ws-ping-timeout","10"]
