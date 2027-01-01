package com.kalkandigital.takvim;

import android.app.job.JobParameters;
import android.app.job.JobService;

/** 15 dakikada bir: dinleyici uyanık mı, panel "buradayım" bilgisini alsın, bekleyen varsa gitsin. */
public final class Beat extends JobService {
  @Override
  public boolean onStartJob(final JobParameters p) {
    Listener.wake(this);
    Listener.rescan();
    Engine.get(this).sync();
    new android.os.Handler()
        .postDelayed(
            new Runnable() {
              @Override
              public void run() {
                jobFinished(p, false);
              }
            },
            25000);
    return true;
  }

  @Override
  public boolean onStopJob(JobParameters p) {
    return false;
  }
}
