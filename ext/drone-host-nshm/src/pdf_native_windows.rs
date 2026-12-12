use super::PdfRenderResponse;
use std::{
    fs::{File, OpenOptions},
    io::{Read, Write},
    os::windows::{
        fs::{MetadataExt, OpenOptionsExt},
        io::AsRawHandle,
    },
    path::{Component, Path, Prefix},
    ptr,
};
use windows::{
    Data::Pdf::{PdfDocument, PdfPageRenderOptions},
    Graphics::Imaging::BitmapEncoder,
    Storage::Streams::{
        Buffer, DataReader, DataWriter, InMemoryRandomAccessStream, InputStreamOptions,
    },
    UI::Color,
    Win32::{
        Foundation::{CloseHandle, HANDLE, HLOCAL, LocalFree},
        Security::{
            ACCESS_ALLOWED_ACE,
            Authorization::{GetSecurityInfo, SE_FILE_OBJECT},
            DACL_SECURITY_INFORMATION, EqualSid, GetAce, GetSecurityDescriptorControl,
            GetTokenInformation, OWNER_SECURITY_INFORMATION, PSECURITY_DESCRIPTOR, PSID,
            SE_DACL_PROTECTED, TOKEN_QUERY, TOKEN_USER, TokenUser,
        },
        System::{
            Threading::{GetCurrentProcess, OpenProcessToken},
            WinRT::{RO_INIT_MULTITHREADED, RoInitialize, RoUninitialize},
        },
    },
};

type Result<T> = std::result::Result<T, Box<dyn std::error::Error>>;
const MAX_INPUT: u64 = 64 * 1024 * 1024;
const OPEN_REPARSE_POINT: u32 = 0x00200000;
const REPARSE_POINT: u32 = 0x400;
const BACKUP_SEMANTICS: u32 = 0x02000000;

struct Descriptor(PSECURITY_DESCRIPTOR);
impl Drop for Descriptor {
    fn drop(&mut self) {
        // GetSecurityInfo allocates one block containing the owner and DACL.
        unsafe {
            let _ = LocalFree(Some(HLOCAL(self.0.0)));
        }
    }
}

fn check_acl(dir: &File) -> Result<()> {
    let mut owner = PSID::default();
    let mut acl = ptr::null_mut();
    let mut sd = PSECURITY_DESCRIPTOR::default();
    // SAFETY: the open directory outlives the call, and the descriptor guard
    // keeps every returned pointer alive while we inspect its single ACE.
    unsafe {
        GetSecurityInfo(
            HANDLE(dir.as_raw_handle()),
            SE_FILE_OBJECT,
            OWNER_SECURITY_INFORMATION | DACL_SECURITY_INFORMATION,
            Some(&mut owner),
            None,
            Some(&mut acl),
            None,
            Some(&mut sd),
        )
        .ok()?;
        let _guard = Descriptor(sd);
        let mut control = 0;
        GetSecurityDescriptorControl(sd, &mut control, &mut 0)?;
        if control & SE_DACL_PROTECTED.0 == 0
            || owner.0.is_null()
            || acl.is_null()
            || (*acl).AceCount != 1
        {
            return Err("Unprotected PDF directory".into());
        }
        let mut entry = ptr::null_mut();
        GetAce(acl, 0, &mut entry)?;
        let header = &*entry.cast::<windows::Win32::Security::ACE_HEADER>();
        // ACCESS_ALLOWED_ACE, OI | CI, FILE_ALL_ACCESS.
        if header.AceType != 0
            || header.AceFlags != 3
            || usize::from(header.AceSize) < size_of::<ACCESS_ALLOWED_ACE>()
        {
            return Err("Unexpected PDF directory ACE".into());
        }
        let ace = entry.cast::<ACCESS_ALLOWED_ACE>();
        if (*ace).Mask != 0x1f01ff {
            return Err("Unexpected PDF directory rights".into());
        }
        let mut token = HANDLE::default();
        OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &mut token)?;
        // TOKEN_USER and the variable-sized SID fit in this aligned buffer.
        let mut storage = [0usize; 32];
        let info = GetTokenInformation(
            token,
            TokenUser,
            Some(storage.as_mut_ptr().cast()),
            size_of_val(&storage) as u32,
            &mut 0,
        );
        CloseHandle(token)?;
        info?;
        let sid = (*storage.as_ptr().cast::<TOKEN_USER>()).User.Sid;
        EqualSid(sid, owner)?;
        EqualSid(sid, PSID(ptr::addr_of_mut!((*ace).SidStart).cast()))?;
    }
    Ok(())
}

fn local_path(path: &Path) -> bool {
    path.is_absolute()
        && matches!(path.components().next(), Some(Component::Prefix(p)) if matches!(p.kind(), Prefix::Disk(_) | Prefix::VerbatimDisk(_)))
        && path.components().all(|c| match c {
            Component::Normal(name) => !name.to_string_lossy().contains(':'),
            Component::ParentDir => false,
            _ => true,
        })
}

fn open_stage(dir: &Path) -> Result<(File, std::path::PathBuf)> {
    if !local_path(dir)
        || !dir.file_name().and_then(|v| v.to_str()).is_some_and(|v| {
            v.strip_prefix("drone-pdf-").is_some_and(|suffix| {
                !suffix.is_empty()
                    && suffix
                        .bytes()
                        .all(|b| b.is_ascii_alphanumeric() || b == b'-')
            })
        })
    {
        return Err("Invalid PDF directory".into());
    }
    // Do not re-traverse a caller-controlled junction after rendering.
    let stage = std::env::temp_dir()
        .canonicalize()?
        .join(dir.file_name().ok_or("Invalid stage")?);
    let supplied = dir.to_str().ok_or("Invalid stage")?;
    let plain = stage.to_str().ok_or("Invalid stage")?.strip_prefix(r"\\?\");
    if dir != stage && Some(supplied) != plain {
        return Err("Redirected PDF directory".into());
    }
    // Deny delete sharing until the exclusive output handle has closed.
    let handle = OpenOptions::new()
        .read(true)
        .share_mode(3)
        .custom_flags(BACKUP_SEMANTICS | OPEN_REPARSE_POINT)
        .open(&stage)?;
    let meta = handle.metadata()?;
    if !meta.is_dir()
        || meta.file_attributes() & REPARSE_POINT != 0
        || stage.canonicalize()? != stage
    {
        return Err("Invalid PDF directory".into());
    }
    check_acl(&handle)?;
    Ok((handle, stage))
}

fn read_pdf(path: &Path) -> Result<Vec<u8>> {
    if !local_path(path) {
        return Err("Invalid PDF path".into());
    }
    let file = OpenOptions::new()
        .read(true)
        .share_mode(1)
        .custom_flags(OPEN_REPARSE_POINT)
        .open(path)?;
    let meta = file.metadata()?;
    if !meta.is_file()
        || meta.file_attributes() & REPARSE_POINT != 0
        || meta.len() == 0
        || meta.len() > MAX_INPUT
    {
        return Err("Expected regular PDF up to 64 MiB".into());
    }
    let mut data = Vec::with_capacity(meta.len() as usize);
    file.take(MAX_INPUT + 1).read_to_end(&mut data)?;
    if data.len() as u64 != meta.len() {
        return Err("PDF length changed".into());
    }
    Ok(data)
}

struct Apartment;
impl Drop for Apartment {
    fn drop(&mut self) {
        unsafe { RoUninitialize() }
    }
}

struct Raster {
    count: u32,
    width: u32,
    height: u32,
    png: Vec<u8>,
}

fn rasterize(bytes: Vec<u8>, index: u32, edge: u32, dpi: f64) -> Result<Raster> {
    // Call only on a fresh thread, independent of the UI's COM apartment.
    unsafe { RoInitialize(RO_INIT_MULTITHREADED)? };
    let _apartment = Apartment;
    let source = InMemoryRandomAccessStream::new()?;
    {
        let writer = DataWriter::new()?;
        writer.WriteBytes(&bytes)?;
        if source.WriteAsync(&writer.DetachBuffer()?)?.join()? as usize != bytes.len() {
            return Err("Short PDF stream write".into());
        }
    }
    drop(bytes);
    source.Seek(0)?;
    let doc = PdfDocument::LoadFromStreamAsync(&source)?.join()?;
    let count = doc.PageCount()?;
    if count > 10000 || !(1..=count).contains(&index) {
        return Err("Invalid PDF page".into());
    }
    let page = doc.GetPage(index - 1)?;
    let size = page.Size()?;
    let (w, h) = (f64::from(size.Width), f64::from(size.Height));
    if !(w.is_finite() && h.is_finite() && w > 0.0 && h > 0.0) {
        return Err("Invalid page size".into());
    }
    // WinRT reports device-independent pixels at 96 dpi.
    let scale = (dpi / 96.0).min(f64::from(edge) / w.max(h));
    let width = (w * scale).round().max(1.0) as u32;
    let height = (h * scale).round().max(1.0) as u32;
    let options = PdfPageRenderOptions::new()?;
    options.SetDestinationWidth(width)?;
    options.SetDestinationHeight(height)?;
    options.SetBackgroundColor(Color {
        A: 255,
        R: 255,
        G: 255,
        B: 255,
    })?;
    options.SetIsIgnoringHighContrast(true)?;
    options.SetBitmapEncoderId(BitmapEncoder::PngEncoderId()?)?;
    let target = InMemoryRandomAccessStream::new()?;
    page.RenderWithOptionsToStreamAsync(&target, &options)?
        .join()?;
    page.Close()?;
    let len = target.Size()?;
    if !(24..=4 * 1024 * 1024).contains(&len) {
        return Err("Invalid PNG size".into());
    }
    target.Seek(0)?;
    let buffer = target
        .ReadAsync(
            &Buffer::Create(len as u32)?,
            len as u32,
            InputStreamOptions::None,
        )?
        .join()?;
    let mut png = vec![0; len as usize];
    DataReader::FromBuffer(&buffer)?.ReadBytes(&mut png)?;
    if !png.starts_with(b"\x89PNG\r\n\x1a\n")
        || png[16..20] != width.to_be_bytes()
        || png[20..24] != height.to_be_bytes()
    {
        return Err("Invalid PNG".into());
    }
    Ok(Raster {
        count,
        width,
        height,
        png,
    })
}

pub(super) fn render_staged(
    pdf: &str,
    index: u32,
    edge: u32,
    dpi: f64,
    dir: &str,
) -> Result<PdfRenderResponse> {
    if !(1..=10000).contains(&index)
        || !(512..=2048).contains(&edge)
        || !(72.0..=220.0).contains(&dpi)
    {
        return Err("Invalid PDF request".into());
    }
    let dir = Path::new(dir);
    let (_handle, stage) = open_stage(dir)?;
    let bytes = read_pdf(Path::new(pdf))?;
    let raster = std::thread::Builder::new()
        .spawn(move || rasterize(bytes, index, edge, dpi).map_err(|e| e.to_string()))?
        .join()
        .map_err(|_| "PDF worker failed")??;
    let name = format!("page-{index}.png");
    let path = dir.join(&name);
    let mut output = OpenOptions::new()
        .write(true)
        .create_new(true)
        .share_mode(0)
        .open(stage.join(name))?;
    output.write_all(&raster.png)?;
    Ok(PdfRenderResponse {
        ok: true,
        page_count: raster.count,
        bytes: raster.png.len(),
        width: raster.width,
        height: raster.height,
        path: path.to_str().ok_or("Invalid path")?.into(),
        error: None,
    })
}

#[cfg(test)]
mod tests {
    use super::super::tests::build_minimal_pdf;
    use super::*;

    #[test]
    fn renders_pdf_at_requested_dpi_and_caps_long_edge() {
        let image = rasterize(build_minimal_pdf(), 1, 512, 144.0).unwrap();
        assert_eq!((image.count, image.width, image.height), (1, 400, 200));
        let capped = rasterize(build_minimal_pdf(), 1, 512, 216.0).unwrap();
        assert_eq!((capped.width, capped.height), (512, 256));
        assert!(rasterize(build_minimal_pdf(), 2, 512, 144.0).is_err());
    }

    #[test]
    fn renders_only_to_fresh_files_in_a_private_stage() {
        let mut nonce = [0; 16];
        getrandom::fill(&mut nonce).unwrap();
        let dir = std::env::temp_dir().canonicalize().unwrap();
        // Windows PowerShell uses .NET Framework paths without the verbatim prefix.
        let stage = dir.join(format!("drone-pdf-{:032x}", u128::from_le_bytes(nonce)));
        let name = stage.to_str().unwrap().trim_start_matches(r"\\?\");
        let shell = Path::new(&std::env::var_os("SystemRoot").unwrap())
            .join(r"System32\WindowsPowerShell\v1.0\powershell.exe");
        let status = std::process::Command::new(shell)
            .env("DRONE_TEST_STAGE", name)
            .args([
                "-NoProfile",
                "-NonInteractive",
                "-Command",
                r#"
                $ErrorActionPreference = 'Stop'
                $user = [Security.Principal.WindowsIdentity]::GetCurrent().User
                $acl = [Security.AccessControl.DirectorySecurity]::new()
                $acl.SetOwner($user)
                $acl.SetAccessRuleProtection($true, $false)
                $acl.AddAccessRule([Security.AccessControl.FileSystemAccessRule]::new(
                    $user, 'FullControl', 'ContainerInherit, ObjectInherit', 'None', 'Allow'))
                [IO.DirectoryInfo]::new($env:DRONE_TEST_STAGE).Create($acl)
            "#,
            ])
            .status()
            .unwrap();
        assert!(status.success());
        let pdf = stage.join("sample.pdf");
        std::fs::write(&pdf, build_minimal_pdf()).unwrap();
        let render = || render_staged(pdf.to_str().unwrap(), 1, 512, 144.0, name);
        let result = render().unwrap();
        let path = Path::new(name).join("page-1.png");
        assert_eq!(Path::new(&result.path), path);
        let png = std::fs::read(&path).unwrap();
        assert_eq!(png.len(), result.bytes);
        assert!(render().is_err());
        assert_eq!(std::fs::read(&path).unwrap(), png);
        std::fs::remove_dir_all(stage).unwrap();
    }

    #[test]
    fn refuses_untrusted_stage_and_device_paths() {
        assert!(open_stage(&std::env::temp_dir()).is_err());
        for path in [
            r"\\server\share\doc.pdf",
            r"\\.\pipe\doc",
            r"C:\doc:stream",
            r"..\doc.pdf",
        ] {
            assert!(!local_path(Path::new(path)));
        }
    }
}
