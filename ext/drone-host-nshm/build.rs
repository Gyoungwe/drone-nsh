fn main() {
    println!("cargo:rerun-if-env-changed=DRONE_NSH_HOST_SHA256");
    println!("cargo:rerun-if-env-changed=DRONE_NSH_SHELL_VERSION");
    println!("cargo:rerun-if-env-changed=DRONE_NSH_NODE");
    println!("cargo:rerun-if-env-changed=DRONE_NSH_HOST_ROOT");
    println!("cargo:rerun-if-changed=build.rs");
}
