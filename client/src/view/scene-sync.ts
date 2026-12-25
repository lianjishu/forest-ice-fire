import Phaser from "phaser";

/**
 * Keep the single screen scene in sync without restarting an asset load that is already pending.
 * Paused/sleeping scenes are retained by Phaser, so they need their matching resume/wake operation.
 */
export function syncManagedScene(sceneManager: Phaser.Scenes.SceneManager, key: string): void {
  const target = sceneManager.getScene(key);
  const targetStatus = target?.sys.settings.status;
  const targetPending =
    targetStatus !== undefined &&
    targetStatus >= Phaser.Scenes.START &&
    targetStatus <= Phaser.Scenes.CREATING;

  for (const scene of sceneManager.getScenes(false)) {
    if (scene.scene.key === key) continue;
    if (sceneManager.isActive(scene) || sceneManager.isPaused(scene)) {
      sceneManager.stop(scene);
    }
  }

  if (targetPending || sceneManager.isActive(key)) return;
  if (sceneManager.isPaused(key)) sceneManager.resume(key);
  else if (sceneManager.isSleeping(key)) sceneManager.wake(key);
  else sceneManager.start(key);
}
