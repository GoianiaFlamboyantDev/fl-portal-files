import http.client
import socket
connection = http.client.HTTPConnection('localhost', timeout=3)
connection.sock = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
connection.sock.settimeout(3)
connection.sock.connect('/exchange/worker.sock')
connection.request('GET', '/health')
response = connection.getresponse()
print(response.read().decode())
raise SystemExit(0 if response.status == 200 else 1)
