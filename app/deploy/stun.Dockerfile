FROM coturn/coturn:4.14.0-alpine

USER root
RUN cp /usr/bin/turnserver /usr/local/bin/turnserver-unprivileged
USER nobody:nogroup

CMD ["/usr/local/bin/turnserver-unprivileged", "-c", "/etc/coturn/turnserver.conf"]
