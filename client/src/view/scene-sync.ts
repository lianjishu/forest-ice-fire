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
    const status = scene.sys?.settings?.status;
    // A non-target scene that is still START/LOADING/CREATING is not yet "active" (Phaser's
    // isActive() only covers RUNNING), but stopping it now detaches its loader completion listener
    // so create() never runs and it can't later wake up alongside gameplay. The target's pending
    // load is still protected by targetPending above.
    const pending =
      status !== undefined && status >= Phaser.Scenes.START && status <= Phaser.Scenes.CREATING;
    if (pending || sceneManager.isActive(scene) || sceneManager.isPaused(scene)) {
      sceneManager.stop(scene);
    }
  }

  if (targetPending || sceneManager.isActive(key)) return;
  if (sceneManager.isPaused(key)) sceneManager.resume(key);
  else if (sceneManager.isSleeping(key)) sceneManager.wake(key);
  else sceneManager.start(key);
}
