# 素材工具箱后端。构建和启动见仓库根目录的 compose.yaml。
# 数据（素材库、处理结果）不打进镜像，由 compose 从宿主机挂进来：容器删了重建，数据还在。
FROM python:3.10-slim

WORKDIR /app/server
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY . .

# 容器里要监听 0.0.0.0，外面才连得进来；对不对外开放由 compose 的端口映射决定（只映射到本机的 127.0.0.1）。
# 直接 python main.py 那种跑法监听的是 127.0.0.1，在容器里会连不上，所以这里用 uvicorn 命令启动。
CMD ["uvicorn", "main:app", "--host", "0.0.0.0", "--port", "8898"]
