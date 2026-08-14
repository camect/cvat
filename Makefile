PROJECT := cvat

COMPOSE := docker compose \
	-p $(PROJECT) \
	-f docker-compose.yml \
	-f docker-compose.dev.yml \
	-f components/serverless/docker-compose.serverless.yml \
	-f docker-compose.override.yml

.PHONY: help \
	ui-build ui-up ui-restart ui-rebuild ui-logs ui-status \
	server-build server-up server-restart server-rebuild server-logs server-status \
	list-users add-user add-superuser

help:
	@echo "CVAT development commands:"
	@echo ""
	@echo "UI:"
	@echo "  make ui-build      Build cvat_ui"
	@echo "  make ui-up         Start/recreate cvat_ui"
	@echo "  make ui-restart    Restart cvat_ui"
	@echo "  make ui-rebuild    Build and start/recreate cvat_ui"
	@echo "  make ui-logs       Follow cvat_ui logs"
	@echo "  make ui-status     Show cvat_ui container status"
	@echo ""
	@echo "Server:"
	@echo "  make server-build    Build cvat_server"
	@echo "  make server-up       Start/recreate cvat_server"
	@echo "  make server-restart  Restart cvat_server"
	@echo "  make server-rebuild  Build and start/recreate cvat_server"
	@echo "  make server-logs     Follow cvat_server logs"
	@echo "  make server-status   Show cvat_server container status"
	@echo ""
	@echo "Users:"
	@echo "  make list-users      List CVAT users and user types"
	@echo "  make add-user        Create a normal CVAT user interactively"
	@echo "  make add-superuser   Create a CVAT superuser interactively"

ui-build:
	$(COMPOSE) build cvat_ui

ui-up:
	$(COMPOSE) up -d cvat_ui

ui-restart:
	$(COMPOSE) restart cvat_ui

ui-rebuild:
	$(COMPOSE) up -d --build cvat_ui

ui-logs:
	$(COMPOSE) logs -f --tail=100 cvat_ui

ui-status:
	$(COMPOSE) ps cvat_ui

server-build:
	$(COMPOSE) build cvat_server

server-up:
	$(COMPOSE) up -d cvat_server

server-restart:
	$(COMPOSE) restart cvat_server

server-rebuild:
	$(COMPOSE) up -d --build cvat_server

server-logs:
	$(COMPOSE) logs -f --tail=100 cvat_server

server-status:
	$(COMPOSE) ps cvat_server

list-users:
	docker exec -it cvat_server \
		python3 /home/django/manage.py shell -c \
		'import django; from django.contrib.auth import get_user_model; \
		User = get_user_model(); \
		[print(f"{u.id}\t{u.username}\t{u.email}\t" + \
		("superuser" if u.is_superuser else "staff" if u.is_staff else "user") + \
		f"\tactive={u.is_active}") for u in User.objects.order_by("id")]'

add-user:
	docker exec -it cvat_server \
		python3 /home/django/manage.py shell -c \
		'import getpass, sys; from django.contrib.auth import get_user_model; \
		User = get_user_model(); \
		username = input("Username: ").strip(); \
		email = input("Email address (optional): ").strip(); \
		User.objects.filter(username=username).exists() and sys.exit("User already exists"); \
		password = getpass.getpass("Password: "); \
		confirm = getpass.getpass("Password (again): "); \
		password != confirm and sys.exit("Passwords do not match"); \
		User.objects.create_user(username=username, email=email, password=password); \
		print(f"Created normal user: {username}")'

add-superuser:
	docker exec -it cvat_server \
		bash -ic 'python3 ~/manage.py createsuperuser'
