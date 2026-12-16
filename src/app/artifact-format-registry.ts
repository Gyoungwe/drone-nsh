export interface CodeExtMeta {
  readonly language: string;
  readonly labelZh: string;
  readonly labelEn: string;
}

export interface BinaryExtMeta {
  readonly labelZh: string;
  readonly labelEn: string;
  readonly descriptionZh: string;
  readonly descriptionEn: string;
}

export interface LabelMeta {
  readonly labelZh: string;
  readonly labelEn: string;
}

export const CODE_EXTENSIONS: Readonly<Record<string, CodeExtMeta>> = {
  py: { language: "python", labelZh: "Python", labelEn: "Python" },
  r: { language: "r", labelZh: "R 脚本", labelEn: "R" },
  ts: { language: "typescript", labelZh: "TypeScript", labelEn: "TypeScript" },
  tsx: { language: "tsx", labelZh: "TSX", labelEn: "TSX" },
  js: { language: "javascript", labelZh: "JavaScript", labelEn: "JavaScript" },
  jsx: { language: "jsx", labelZh: "JSX", labelEn: "JSX" },
  mjs: { language: "javascript", labelZh: "JavaScript", labelEn: "JavaScript" },
  cjs: { language: "javascript", labelZh: "JavaScript", labelEn: "JavaScript" },
  sh: { language: "bash", labelZh: "Shell", labelEn: "Shell" },
  bash: { language: "bash", labelZh: "Bash", labelEn: "Bash" },
  zsh: { language: "bash", labelZh: "Zsh", labelEn: "Zsh" },
  sql: { language: "sql", labelZh: "SQL", labelEn: "SQL" },
  yaml: { language: "yaml", labelZh: "YAML", labelEn: "YAML" },
  yml: { language: "yaml", labelZh: "YAML", labelEn: "YAML" },
  toml: { language: "toml", labelZh: "TOML", labelEn: "TOML" },
  xml: { language: "xml", labelZh: "XML", labelEn: "XML" },
  jats: { language: "xml", labelZh: "JATS 文献 XML", labelEn: "JATS XML" },
  csl: { language: "xml", labelZh: "CSL 引文样式", labelEn: "CSL Style" },
  css: { language: "css", labelZh: "CSS", labelEn: "CSS" },
  rs: { language: "rust", labelZh: "Rust", labelEn: "Rust" },
  go: { language: "go", labelZh: "Go", labelEn: "Go" },
  nf: { language: "groovy", labelZh: "Nextflow", labelEn: "Nextflow" },
  smk: { language: "python", labelZh: "Snakemake", labelEn: "Snakemake" },
  dockerfile: { language: "dockerfile", labelZh: "Dockerfile", labelEn: "Dockerfile" },
  ini: { language: "ini", labelZh: "INI 配置", labelEn: "INI" },
  cfg: { language: "ini", labelZh: "配置文件", labelEn: "Config" },
  tex: { language: "latex", labelZh: "LaTeX", labelEn: "LaTeX" },
  latex: { language: "latex", labelZh: "LaTeX", labelEn: "LaTeX" },
  bib: { language: "bibtex", labelZh: "BibTeX", labelEn: "BibTeX" },
  bibtex: { language: "bibtex", labelZh: "BibTeX", labelEn: "BibTeX" },
};

export const IMAGE_EXTENSIONS: Readonly<Record<string, LabelMeta>> = {
  png: { labelZh: "PNG 图片", labelEn: "PNG Image" },
  jpg: { labelZh: "JPG 图片", labelEn: "JPG Image" },
  jpeg: { labelZh: "JPEG 图片", labelEn: "JPEG Image" },
  webp: { labelZh: "WebP 图片", labelEn: "WebP Image" },
  gif: { labelZh: "GIF 图片", labelEn: "GIF Image" },
  bmp: { labelZh: "BMP 图片", labelEn: "BMP Image" },
};

export const BINARY_EXTENSIONS: Readonly<Record<string, BinaryExtMeta>> = {
  tif: {
    labelZh: "TIFF 科研图像",
    labelEn: "TIFF Image",
    descriptionZh: "高分辨率无损 TIFF 科研图像，请点击下方按钮使用系统预览或专业图像软件查看完整细节。",
    descriptionEn: "High-resolution TIFF scientific image. Open with system Preview or an image viewer.",
  },
  tiff: {
    labelZh: "TIFF 科研图像",
    labelEn: "TIFF Image",
    descriptionZh: "高分辨率无损 TIFF 科研图像，请点击下方按钮使用系统预览或专业图像软件查看完整细节。",
    descriptionEn: "High-resolution TIFF scientific image. Open with system Preview or an image viewer.",
  },
  eps: {
    labelZh: "EPS 矢量图",
    labelEn: "EPS Vector Figure",
    descriptionZh: "出版级 Encapsulated PostScript 矢量图，请使用系统预览或矢量绘图软件查看。",
    descriptionEn: "Publication EPS vector graphic. Open with system Preview or a vector editor.",
  },
  docx: {
    labelZh: "DOCX 文档",
    labelEn: "DOCX Document",
    descriptionZh: "Microsoft Word 富文本文档，可使用系统默认办公软件打开编辑。",
    descriptionEn: "Word document. Open with your system default office application.",
  },
  xlsx: {
    labelZh: "XLSX 表格",
    labelEn: "XLSX Spreadsheet",
    descriptionZh: "Excel 多工作表数据文件，可使用 Excel / Numbers / WPS 打开查看完整工作簿。",
    descriptionEn: "Excel workbook. Open with your system spreadsheet application.",
  },
  xls: {
    labelZh: "XLS 表格",
    labelEn: "XLS Spreadsheet",
    descriptionZh: "Excel 数据文件，可使用系统默认表格软件打开查看。",
    descriptionEn: "Legacy Excel spreadsheet. Open with your system spreadsheet application.",
  },
  pptx: {
    labelZh: "PPTX 演示文稿",
    labelEn: "PPTX Presentation",
    descriptionZh: "幻灯片演示文稿，可使用 PowerPoint / Keynote 打开播放或编辑。",
    descriptionEn: "Presentation deck. Open with PowerPoint or Keynote.",
  },
  h5ad: {
    labelZh: "H5AD 单细胞数据",
    labelEn: "AnnData (H5AD)",
    descriptionZh: "HDF5 封装的单细胞转录组 AnnData 二进制矩阵，适合在 Python (scanpy/anndata) 中分析。",
    descriptionEn: "HDF5 AnnData single-cell dataset for Python (scanpy / anndata).",
  },
  rds: {
    labelZh: "RDS 数据对象",
    labelEn: "R Data (RDS)",
    descriptionZh: "R 语言单对象序列化二进制文件（如 Seurat/SingleCellExperiment），可用 readRDS() 加载。",
    descriptionEn: "Serialized R object (e.g. Seurat). Load in R via readRDS().",
  },
  rda: {
    labelZh: "RDA 数据集",
    labelEn: "R Data (RDA)",
    descriptionZh: "R 语言工作区数据归档文件，可用 load() 在 R 环境中读取。",
    descriptionEn: "R workspace archive. Load in R via load().",
  },
  bam: {
    labelZh: "BAM 比对文件",
    labelEn: "BAM Alignment",
    descriptionZh: "二进制压缩序列比对文件，可使用 IGV 或 samtools 查看。",
    descriptionEn: "Binary sequence alignment file. Inspect with IGV or samtools.",
  },
  cram: {
    labelZh: "CRAM 比对文件",
    labelEn: "CRAM Alignment",
    descriptionZh: "基于参考基因组的压缩比对文件，可使用 IGV 或 samtools 查看。",
    descriptionEn: "Reference-compressed alignment file. Inspect with IGV or samtools.",
  },
  gz: {
    labelZh: "GZ 压缩文件",
    labelEn: "Gzip Archive",
    descriptionZh: "Gzip 压缩二进制文件，可使用系统归档工具或命令行解压查看。",
    descriptionEn: "Gzip compressed archive. Open with your system archive utility.",
  },
  zip: {
    labelZh: "ZIP 压缩包",
    labelEn: "ZIP Archive",
    descriptionZh: "ZIP 归档压缩包，可点击系统打开直接解压或浏览内容。",
    descriptionEn: "ZIP archive. Open with your system archive utility.",
  },
  tar: {
    labelZh: "TAR 归档包",
    labelEn: "TAR Archive",
    descriptionZh: "TAR 打包归档文件，可使用系统归档工具打开。",
    descriptionEn: "TAR archive. Open with your system archive utility.",
  },
  parquet: {
    labelZh: "Parquet 数据表",
    labelEn: "Parquet Table",
    descriptionZh: "Apache Parquet 列式二进制数据表，适合 DuckDB / Pandas / Polars 读取。",
    descriptionEn: "Columnar Apache Parquet table for DuckDB, Pandas, or Polars.",
  },
  feather: {
    labelZh: "Feather 数据表",
    labelEn: "Feather Table",
    descriptionZh: "Apache Arrow Feather 高速列式数据表，适合 Python / R 跨语言读取。",
    descriptionEn: "Apache Arrow Feather binary table for Python or R.",
  },
  npy: {
    labelZh: "NPY 数组",
    labelEn: "NumPy Array",
    descriptionZh: "NumPy 二进制多维数组文件，可用 numpy.load() 读取。",
    descriptionEn: "NumPy binary array. Load in Python via numpy.load().",
  },
  npz: {
    labelZh: "NPZ 数组包",
    labelEn: "NumPy Archive",
    descriptionZh: "NumPy 压缩多数组归档文件，可用 numpy.load() 读取。",
    descriptionEn: "Compressed NumPy multi-array archive. Load via numpy.load().",
  },
};

export const SPECIAL_TEXT_EXTENSIONS: Readonly<Record<string, LabelMeta>> = {
  txt: { labelZh: "纯文本", labelEn: "Plain Text" },
  log: { labelZh: "日志文件", labelEn: "Log" },
  ris: { labelZh: "RIS 引文", labelEn: "RIS Citation" },
  enw: { labelZh: "EndNote 引文", labelEn: "EndNote Citation" },
  vcf: { labelZh: "VCF 变异记录", labelEn: "VCF" },
  bed: { labelZh: "BED 区间", labelEn: "BED" },
  gtf: { labelZh: "GTF 注释", labelEn: "GTF" },
  gff: { labelZh: "GFF 注释", labelEn: "GFF" },
  gff3: { labelZh: "GFF3 注释", labelEn: "GFF3" },
  fa: { labelZh: "FASTA 序列", labelEn: "FASTA" },
  fasta: { labelZh: "FASTA 序列", labelEn: "FASTA" },
  fna: { labelZh: "FASTA 核酸序列", labelEn: "FASTA Nucleotide" },
  faa: { labelZh: "FASTA 蛋白序列", labelEn: "FASTA Protein" },
  fq: { labelZh: "FASTQ 测序", labelEn: "FASTQ" },
  fastq: { labelZh: "FASTQ 测序", labelEn: "FASTQ" },
  nwk: { labelZh: "Newick 进化树", labelEn: "Newick Tree" },
  newick: { labelZh: "Newick 进化树", labelEn: "Newick Tree" },
  nex: { labelZh: "NEXUS 序列/树", labelEn: "NEXUS" },
  nexus: { labelZh: "NEXUS 序列/树", labelEn: "NEXUS" },
  phy: { labelZh: "PHYLIP 比对", labelEn: "PHYLIP" },
  aln: { labelZh: "序列比对 (ALN)", labelEn: "Alignment (ALN)" },
};
