# Halo 2.x 自定义镜像（主题/配置/健康检查统一封装）
FROM halohub/halo:2.27.4

ENV TZ=Asia/Shanghai \
    SPRING_PROFILES_ACTIVE=prod

# 自定义主题与插件可放到镜像里（默认从数据卷加载，见 docker-compose）
COPY halo/theme/ /opt/halo-theme/

EXPOSE 8090
VOLUME ["/root/.halo2"]
