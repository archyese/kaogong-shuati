FROM node:22-slim
WORKDIR /app
COPY . .
# 1) 重组分卷题库 tiku.db (自带 MD5 校验)
# 2) 子路径部署补丁: 前端根绝对 /api/ 改相对 ./api/ (挂 yese.ltd/kaogong/ 下)
# 3) ai-config.db 关 WAL 用默认 DELETE 日志, 支持单文件 bind mount 持久化
RUN node tools/reassemble-tiku.mjs \
 && sed -i -e "s|'/api/|'./api/|g" -e "s|\`/api/|\`./api/|g" public/app.js public/local-handler.js \
 && sed -i "s|journal_mode = WAL|journal_mode = DELETE|" lib/ai-agents.mjs \
 && npm ci --omit=dev \
 && rm -f tiku.db.part-*
ENV PORT=3000
EXPOSE 3000
CMD ["node", "server.mjs", "3000"]