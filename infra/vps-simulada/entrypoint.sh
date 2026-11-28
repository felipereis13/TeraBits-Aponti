#!/bin/sh
set -eu

host_key_root=/var/lib/terabits/ssh
install -d -m 700 "$host_key_root/etc/ssh"
ssh-keygen -A -f "$host_key_root"

public_key=/run/terabits/deployer.pub
if [ ! -f "$public_key" ] || ! ssh-keygen -l -f "$public_key" >/dev/null; then
    echo 'A chave publica de deployer deve ser um arquivo OpenSSH valido.' >&2
    exit 1
fi

install -d -o deployer -g deployer -m 700 /home/deployer/.ssh
install -o deployer -g deployer -m 600 "$public_key" /home/deployer/.ssh/authorized_keys

mkdir -p /run/sshd
/usr/sbin/sshd -t
/usr/sbin/sshd

exec dockerd-entrypoint.sh "$@"
