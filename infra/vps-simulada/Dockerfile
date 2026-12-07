FROM docker:29.10.1-dind

RUN apk add --no-cache --upgrade openssh-client-common openssh-server openssh-keygen \
    && (getent group docker >/dev/null || addgroup -S docker) \
    && adduser -D -s /bin/sh deployer \
    && addgroup deployer docker \
    && sed -i 's/^deployer:[^:]*:/deployer:*:/' /etc/shadow \
    && ln -s /usr/local/bin/docker /usr/bin/docker

COPY sshd_config /etc/ssh/sshd_config
COPY --chmod=755 entrypoint.sh /usr/local/bin/terabits-vps-entrypoint

ENTRYPOINT ["terabits-vps-entrypoint"]
CMD ["dockerd", "--host=unix:///var/run/docker.sock", "--group=docker"]
