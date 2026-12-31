//! A host's vital signs for the health page, read as cheaply as possible:
//! one short command, a handful of tiny processes, nothing written to disk.

use serde::Serialize;

/// Output kept from the command; real answers are a few KiB.
pub const MAX_OUTPUT: usize = 256 * 1024;

/// Failed units reported at most.
const MAX_UNITS: usize = 50;

#[derive(Debug, Clone, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Health {
    /// Busy share of all CPUs over about half a second, 0 to 100.
    pub cpu: Option<f64>,
    pub cpus: Option<usize>,
    /// Load averages over 1, 5 and 15 minutes.
    pub load: Option<[f64; 3]>,
    pub uptime_secs: Option<u64>,
    pub memory: Option<Usage>,
    pub disks: Vec<Disk>,
    /// Failed systemd units; `None` when not asked for or not available.
    pub failed_units: Option<Vec<String>>,
}

/// Bytes.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub struct Usage {
    pub used: u64,
    pub total: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Disk {
    pub mount: String,
    /// `total` leaves out blocks reserved for root, like `df`'s percentage.
    #[serde(flatten)]
    pub usage: Usage,
}

/// The command to run. `units` adds the failed systemd units, the one part
/// that asks a daemon instead of the kernel.
pub fn command(units: bool) -> String {
    // Runs in `sh` whatever the login shell is, so no single quotes inside.
    // `df -l` skips network disks, which can hang when their server is gone.
    // CPU use needs two readings; sleeping between them costs nothing.
    let units = if units {
        "if command -v systemctl >/dev/null 2>&1; then echo \"== units\"; \
         $t systemctl --failed --no-legend --plain --no-pager 2>/dev/null && echo \"== units-ok\"; fi; "
    } else {
        ""
    };
    format!(
        "sh -c 'export LC_ALL=C; t=; command -v timeout >/dev/null 2>&1 && t=\"timeout 3\"; \
         echo \"== disks\"; $t df -lkP 2>/dev/null; {units}\
         echo \"== memory\"; grep -E \"^(MemTotal|MemFree|MemAvailable|Buffers|Cached):\" /proc/meminfo 2>/dev/null; \
         echo \"== load\"; cat /proc/loadavg 2>/dev/null; \
         echo \"== uptime\"; cat /proc/uptime 2>/dev/null; \
         echo \"== cpu\"; grep \"^cpu\" /proc/stat 2>/dev/null && \
         {{ sleep 0.5 2>/dev/null || sleep 1; grep \"^cpu \" /proc/stat; }}; \
         echo \"== end\"'"
    )
}

/// Reads the command's output. `None` when it did not run to the end.
pub fn parse(out: &str) -> Option<Health> {
    let mut health = Health::default();
    let mut section = "";
    let mut disks: Vec<(String, Disk)> = Vec::new();
    let mut units = Vec::new();
    let mut mem = Memory::default();
    let mut readings: Vec<(u64, u64)> = Vec::new();
    let mut cpus = 0;
    for line in out.lines() {
        if let Some(name) = line.strip_prefix("== ") {
            section = name.trim();
            match section {
                "units-ok" => health.failed_units = Some(std::mem::take(&mut units)),
                "end" => {
                    health.disks = disks.into_iter().map(|(_, d)| d).collect();
                    health.memory = mem.usage();
                    health.cpus = (cpus > 0).then_some(cpus);
                    if let [first, second] = readings[..] {
                        health.cpu = busy(first, second);
                    }
                    return Some(health);
                }
                _ => {}
            }
            continue;
        }
        match section {
            "disks" => add_disk(&mut disks, line),
            "units" => {
                // Older systemd puts a dot in front in spite of --plain.
                let name = line.split_whitespace().find(|w| w.contains('.'));
                if let Some(name) = name.filter(|_| units.len() < MAX_UNITS) {
                    units.push(name.to_owned());
                }
            }
            "memory" => mem.read(line),
            "load" => {
                let mut n = line.split_whitespace().map(str::parse::<f64>);
                if let (Some(Ok(a)), Some(Ok(b)), Some(Ok(c))) = (n.next(), n.next(), n.next()) {
                    health.load = Some([a, b, c]);
                }
            }
            "uptime" => {
                health.uptime_secs = line
                    .split(['.', ' '])
                    .next()
                    .and_then(|secs| secs.parse().ok());
            }
            "cpu" => {
                if line.starts_with("cpu ") {
                    readings.extend(cpu_times(line));
                } else {
                    cpus += 1;
                }
            }
            _ => {}
        }
    }
    None
}

/// In KiB, as in /proc/meminfo.
#[derive(Default)]
struct Memory {
    total: Option<u64>,
    available: Option<u64>,
    /// Free, buffers and cache: an estimate for kernels before 3.14.
    reclaimable: u64,
}

impl Memory {
    fn read(&mut self, line: &str) {
        let Some((key, rest)) = line.split_once(':') else {
            return;
        };
        let Some(Ok(kib)) = rest.split_whitespace().next().map(str::parse::<u64>) else {
            return;
        };
        match key {
            "MemTotal" => self.total = Some(kib),
            "MemAvailable" => self.available = Some(kib),
            _ => self.reclaimable = self.reclaimable.saturating_add(kib),
        }
    }

    fn usage(&self) -> Option<Usage> {
        let total = self.total.filter(|t| *t > 0)?;
        let available = self.available.unwrap_or(self.reclaimable);
        Some(Usage {
            used: total.saturating_sub(available).saturating_mul(1024),
            total: total.saturating_mul(1024),
        })
    }
}

/// Adds a line of `df -lkP`, leaving out what is not a real disk.
fn add_disk(disks: &mut Vec<(String, Disk)>, line: &str) {
    // The device or the mount point may have spaces, so the numbers are found
    // by the percentage between them.
    let words: Vec<&str> = line.split_whitespace().collect();
    let Some(percent) = words.iter().position(|w| {
        w.strip_suffix('%')
            .is_some_and(|n| n.parse::<u32>().is_ok())
    }) else {
        return;
    };
    if percent < 4 || percent + 1 >= words.len() {
        return;
    }
    let number = |i: usize| words[i].parse::<u64>().ok();
    let (Some(used), Some(free)) = (number(percent - 2), number(percent - 1)) else {
        return;
    };
    let device = words[..percent - 3].join(" ");
    let mount = words[percent + 1..].join(" ");
    let virtual_device = matches!(
        device.as_str(),
        "tmpfs" | "devtmpfs" | "udev" | "dev" | "run" | "shm" | "none" | "overlay" | "efivarfs"
    ) || device.starts_with("/dev/loop");
    // In a container the root itself is an overlay.
    if used + free == 0 || (virtual_device && mount != "/") {
        return;
    }
    let disk = Disk {
        mount,
        usage: Usage {
            used: used.saturating_mul(1024),
            total: used.saturating_add(free).saturating_mul(1024),
        },
    };
    // A device mounted twice (bind mounts) is one disk: keep the shorter path.
    match disks.iter_mut().find(|(d, _)| *d == device) {
        Some((_, known)) => {
            if disk.mount.len() < known.mount.len() {
                *known = disk;
            }
        }
        None => disks.push((device, disk)),
    }
}

/// Busy and total time of all CPUs from the `cpu ` line of /proc/stat.
fn cpu_times(line: &str) -> Option<(u64, u64)> {
    // user nice system idle iowait irq softirq steal; the guest times after
    // them are already part of user and nice.
    let times: Vec<u64> = line
        .split_whitespace()
        .skip(1)
        .take(8)
        .map_while(|n| n.parse().ok())
        .collect();
    if times.len() < 4 {
        return None;
    }
    let total: u64 = times.iter().sum();
    let idle = times[3] + times.get(4).copied().unwrap_or(0);
    Some((total - idle, total))
}

fn busy(first: (u64, u64), second: (u64, u64)) -> Option<f64> {
    let total = second.1.checked_sub(first.1).filter(|t| *t > 0)?;
    let busy = second.0.saturating_sub(first.0).min(total);
    #[allow(clippy::cast_precision_loss)]
    Some(busy as f64 * 100.0 / total as f64)
}

#[cfg(test)]
mod tests {
    use super::*;

    const OUT: &str = "\
== disks
Filesystem     1024-blocks     Used Available Capacity Mounted on
udev                996780        0    996780       0% /dev
tmpfs               203524     1024    202500       1% /run
/dev/vda1         25215872 20000000   5000000      80% /
/dev/vda1         25215872 20000000   5000000      80% /var/lib/docker/bind
/dev/loop3           65536    65536         0     100% /snap/core20/1
overlay           25215872 20000000   5000000      80% /var/lib/docker/overlay2/x/merged
/dev/sdb1             1000      100       900      10% /mnt/my data
== units
nginx.service loaded failed failed A web server
● backup.timer loaded failed failed Backup
== units-ok
== memory
MemTotal:        2000 kB
MemFree:          100 kB
MemAvailable:    1500 kB
Buffers:           50 kB
Cached:           700 kB
== load
0.50 0.40 0.30 1/234 5678
== uptime
86400.55 170000.00
== cpu
cpu  100 0 100 800 0 0 0 0 0 0
cpu0 50 0 50 400 0 0 0 0 0 0
cpu1 50 0 50 400 0 0 0 0 0 0
cpu  120 0 105 870 5 0 0 0 0 0
== end
";

    #[test]
    fn reads_everything() {
        let h = parse(OUT).unwrap();
        assert_eq!(h.cpu, Some(25.0));
        assert_eq!(h.cpus, Some(2));
        assert_eq!(h.load, Some([0.5, 0.4, 0.3]));
        assert_eq!(h.uptime_secs, Some(86400));
        let memory = Usage {
            used: 500 * 1024,
            total: 2000 * 1024,
        };
        assert_eq!(h.memory, Some(memory));
        let mounts: Vec<&str> = h.disks.iter().map(|d| d.mount.as_str()).collect();
        assert_eq!(mounts, ["/", "/mnt/my data"]);
        assert_eq!(h.disks[0].usage.total, 25_000_000 * 1024);
        assert_eq!(
            h.failed_units.unwrap(),
            ["nginx.service", "backup.timer"].map(String::from)
        );
    }

    #[test]
    fn cut_output_is_not_a_result() {
        assert_eq!(parse(""), None);
        assert_eq!(parse(OUT.trim_end().trim_end_matches("== end")), None);
    }

    #[test]
    fn missing_parts_stay_empty() {
        // No /proc and no systemd, as on macOS.
        let h = parse("== disks\n== memory\n== load\n== uptime\n== cpu\n== end\n").unwrap();
        assert_eq!(h, Health::default());
        // systemctl failed: unknown, not "no failed units".
        let h = parse("== units\n== end\n").unwrap();
        assert_eq!(h.failed_units, None);
        let h = parse("== units\n== units-ok\n== end\n").unwrap();
        assert_eq!(h.failed_units, Some(vec![]));
    }

    #[test]
    fn old_kernels_without_available_memory() {
        let h = parse(
            "== memory\nMemTotal: 1000 kB\nMemFree: 100 kB\nBuffers: 50 kB\nCached: 250 kB\n== end\n",
        )
        .unwrap();
        assert_eq!(h.memory.unwrap().used, 600 * 1024);
    }

    #[test]
    fn a_container_root_is_a_disk() {
        let h = parse("== disks\noverlay 1000 400 600 40% /\n== end\n").unwrap();
        assert_eq!(h.disks.len(), 1);
    }

    #[test]
    fn the_command_can_be_quoted_once() {
        for units in [false, true] {
            assert_eq!(command(units).matches('\'').count(), 2);
        }
        assert!(!command(false).contains("systemctl"));
        assert!(command(true).contains("systemctl"));
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn the_command_runs_here() {
        let out = std::process::Command::new("sh")
            .args(["-c", &command(true)])
            .output()
            .unwrap();
        let h = parse(&String::from_utf8_lossy(&out.stdout)).unwrap();
        assert!(h.cpu.is_some_and(|c| (0.0..=100.0).contains(&c)));
        assert!(h.memory.is_some_and(|m| m.used <= m.total));
        assert!(h.cpus.is_some() && h.load.is_some() && h.uptime_secs.is_some());
    }
}
