from watchdog.observers import Observer
from watchdog.events import FileSystemEventHandler
import time
import shutil
import os

# Your file paths
source_path = r"MyScript2\Html.html"
target_path = r"MyScript2\assets\game\index.html"

# Folder to watch
watch_folder = os.path.dirname(source_path)
source_filename = os.path.basename(source_path)

class UpdateHandler(FileSystemEventHandler):
    def on_modified(self, event):
        if event.src_path.endswith(source_filename):
            print("Detected change in Html.html — updating index.html...")
            shutil.copyfile(source_path, target_path)
            print("Update complete.")

if __name__ == "__main__":
    event_handler = UpdateHandler()
    observer = Observer()
    observer.schedule(event_handler, watch_folder, recursive=False)
    observer.start()

    print("Watching for changes... Press Ctrl+C to stop.")
    try:
        while True:
            time.sleep(1)
    except KeyboardInterrupt:
        observer.stop()

    observer.join()
