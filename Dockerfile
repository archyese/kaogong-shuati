FROM node:22-slim
WORKDIR /app
COPY . .
# 1) 重组分卷题库 tiku.db (自带 MD5 校验)
# 2) 子路径部署补丁: 前端根绝对 /api/ 改相对 ./api/ (挂 yese.ltd/kaogong/ 下)
# 3) ai-config.db 关 WAL 用默认 DELETE 日志, 支持单文件 bind mount 持久化
# 4) TermVerse 内嵌主题桥(仅新增文件+构建期注入, 不改上游源码, 上游同步零冲突):
#    - tv-boot-head.html 注入 index.html <head>: 首帧前按 ?tv_theme= 定主题(防闪色)
#    - tv-bridge.js 引入 </body> 前(带内容哈希 ?v= 防缓存): 监听 postMessage tv:theme,
#      圆形扩散动画圆心=TermVerse主题按钮位置(同源读父DOM映射), 内嵌屏蔽自带按钮, 独立访问零干预
COPY tv-bridge.js public/tv-bridge.js
RUN node tools/reassemble-tiku.mjs \
 && sed -i -e "s|'/api/|'./api/|g" -e "s|\`/api/|\`./api/|g" public/app.js public/local-handler.js \
 && sed -i "s|journal_mode = WAL|journal_mode = DELETE|" lib/ai-agents.mjs \
 && node -e "const fs=require(\"fs\");const c=fs.readFileSync(\"tv-bridge.js\",\"utf8\");const v=require(\"crypto\").createHash(\"sha256\").update(c).digest(\"hex\").slice(0,8);let h=fs.readFileSync(\"public/index.html\",\"utf8\");h=h.replace(\"</head>\",fs.readFileSync(\"tv-boot-head.html\",\"utf8\")+\"</head>\");h=h.replace(\"</body>\",\"<script src=\\\"./tv-bridge.js?v=\"+v+\"\\\"></script></body>\");fs.writeFileSync(\"public/index.html\",h)" \
 && npm ci --omit=dev \
 && rm -f tiku.db.part-*
ENV PORT=3000
EXPOSE 3000
CMD ["node", "server.mjs", "3000"]
