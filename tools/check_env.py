"""Command-line clients for the dedicated Handoff integration-test environment."""
import os
import shutil
import subprocess


def mysql_command():
  cmd = [os.environ.get("MYSQL_BIN", "mysql"), "--default-character-set=utf8mb4",
         "-u", os.environ.get("MYSQL_USER", "root")]
  if os.getenv("MYSQL_SOCKET"):
    return cmd + ["--protocol=SOCKET", "-h", "localhost", "--socket", os.environ["MYSQL_SOCKET"]]
  return cmd + ["--protocol=TCP", "-h", os.getenv("MYSQL_HOST", "127.0.0.1"),
                "-P", os.getenv("MYSQL_PORT", "3306")]


def run_mysql(*args, script=None):
  env = os.environ.copy()
  if "DB_PASSWORD" in env:
    env.setdefault("MYSQL_PWD", env["DB_PASSWORD"])
  return subprocess.run(mysql_command() + list(args), input=script, env=env,
                        capture_output=True, text=True, encoding="utf-8", errors="replace", check=True)


def mysql(sql):
  return run_mysql("-N", "-B", "tongchuangji", "-e", sql).stdout.strip()


def redis_command():
  client = os.getenv("REDIS_CLI", "redis-cli")
  if not shutil.which(client) and os.getenv("REDIS_CONTAINER"):
    return ["docker", "exec", os.environ["REDIS_CONTAINER"], "redis-cli", "--raw"]
  return [client, "--raw", "-h", os.getenv("REDIS_HOST", "127.0.0.1"), "-p", os.getenv("REDIS_PORT", "6379")]


def redis_cli(*args):
  out = subprocess.run(redis_command() + list(args), capture_output=True, text=True,
                       encoding="utf-8", errors="replace", check=True).stdout.strip()
  if out.startswith(("NOAUTH ", "WRONGPASS ", "ERR ")):
    raise RuntimeError(out)
  return out


def clear_test_keys(pattern):
  if not pattern.startswith("tcj:"):
    raise ValueError("仅允许清除测试实例内的 tcj: 前缀")
  keys = redis_cli("--scan", "--pattern", pattern).splitlines()
  for offset in range(0, len(keys), 100):
    redis_cli("DEL", *keys[offset:offset + 100])
