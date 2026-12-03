# The AstrBot image already contains Python 3.12 and aiohttp, so the webchat
# image stays small and deployable without a separate pip install.
# The frontend build in server/app/static is prebuilt and committed.
FROM soulter/astrbot:latest

ENV PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1

WORKDIR /app

COPY server/app ./app

EXPOSE 8090

CMD ["python", "-m", "app.main"]
