# 0001. 单 Worker 进程内实时通信与定时调度

Status: accepted

尽管基础设施已引入 Redis 用于缓存与限流，V1 后端仍固定以单 Uvicorn Worker（`--workers 1`）运行，将 WebSocket 房间广播、沉浸房间同在状态及 30 秒定时胶囊投递协程全部置于 FastAPI 进程内存中，而非引入 Redis Pub/Sub 与独立任务队列（如 Celery/ARQ）。这显著降低了单机 4 GiB ECS 的内存占用与乱序/重放复杂度；代价是 V1 仅支持单机纵向扩展，后续横向多实例扩容时需将实时广播与协程迁移至外部总线。
