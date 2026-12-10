import uvicorn
from engine import config
if __name__ == "__main__":
    print(f"\n AI Command Office Local Engine\n Office: http://{config.HOST}:{config.PORT}/office\n Token: {config.get_token()}\n (paste this token into Office > Local AI Engine > Connect)\n")
    uvicorn.run("engine.main:app", host=config.HOST, port=config.PORT, log_level="warning")
