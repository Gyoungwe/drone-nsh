/** @internal test-only fixture — never import from production code. */
import type { Localized, PackCommand } from "../../../src/screens/settings/plugins/types";

export interface CatalogEntry {
  id: string; name: Localized; category: Localized; description: Localized; sources: string;
  prompts: Localized[]; commands: PackCommand[]; skills: string[];
}

export const catalog: CatalogEntry[] = [
  {
    id: "literature",
    name: ["科研文献", "Scientific Literature"],
    category: ["文献与引用", "Literature"],
    description: ["检索论文、追踪版本，逐条核对稿件中的引文。", "Find papers, trace versions and check individual citations."],
    sources: "PubMed · Europe PMC · OpenAlex · arXiv · bioRxiv",
    prompts: [
      ["检索近五年关于城市绿地与睡眠质量的纵向研究，给出检索式、样本量、主要混杂因素和 PMID，逐条链接原文。", "Find longitudinal studies of urban greenery and sleep quality from the past five years. Include search terms, sample sizes, key confounders, PMIDs and links."],
      ["核对当前稿件讨论部分的前十条引用，按支持、部分支持、相悖、无法查证分组，在引文视图标出页码或原文位置。", "Check the first ten citations in the discussion. Group by support, partial support, contradiction or unverifiable, and mark source locations in the citation viewer."],
      ["比对项目 BibTeX 和预印本记录，列出可能已正式发表的条目、对应 DOI 和匹配理由，保留不确定项。", "Compare the project BibTeX with preprints. List likely publications, DOIs and reasons for each match, keeping uncertain items."],
    ],
    commands: [
      {"name": "/papers", "task": ["检索论文", "Papers"]},
      {"name": "/citation-audit", "task": ["审阅引文", "Citation audit"]},
      {"name": "/doi-check", "task": ["核对 DOI", "Doi check"]},
    ],
    skills: [
      "pubmed_database",
      "literature_search_europepmc",
      "literature_search_openalex",
      "literature_search_arxiv",
      "literature_search_biorxiv",
    ],
  },
  {
    id: "genomics",
    name: ["基因组与变异", "Genomics & AlphaGenome"],
    category: ["基因与变异", "Genomics"],
    description: ["对照变异注释与组织表达，区分预测和观察证据。", "Distinguish predictions from observed tissue expression."],
    sources: "ClinVar · Ensembl · GTEx · gnomAD · AlphaGenome",
    prompts: [
      ["对照项目中已公开的变异注释表，列出缺少基因组版本、坐标不一致或未记录数据库发布日期的行。", "Flag rows in the published variant table with missing genome builds, inconsistent coordinates or missing database release dates."],
      ["整理 ClinVar 公开记录的评价星级、最新复核日期和提交者分歧，链接原始条目，不作个人诊断。", "Summarize ClinVar review stars, latest reviews and submitter disagreements. Link public records without making personal diagnoses."],
      ["阅读已有 AlphaGenome 结果说明，将预测列与 GTEx 观察数据分栏，标明组织、单位及不能直接比较的原因。", "Compare existing AlphaGenome predictions and GTEx observations in separate columns. Note tissues, units and limits to comparison."],
    ],
    commands: [
      {"name": "/variant-evidence", "task": ["汇总变异证据", "Variant evidence"]},
      {"name": "/atlas", "task": ["查看图谱", "Atlas"]},
      {"name": "/compare-releases", "task": ["比较数据库版本", "Compare releases"]},
    ],
    skills: [
      "alphagenome_atlas_website_links",
      "alphagenome_single_variant_analysis",
      "alphagenome_variant_impact_score",
      "clinvar_database",
      "dbsnp_database",
      "ensembl_database",
      "gnomad_database",
      "gtex_database",
      "encode_ccres_database",
      "jaspar_database",
      "ucsc_conservation_and_tfbs",
      "unibind_database",
      "human_protein_atlas_database",
    ],
  },
  {
    id: "structure",
    name: ["结构生物学与化学", "Structural Biology & Chemistry"],
    category: ["结构与化学", "Chemistry"],
    description: ["检索蛋白结构，核对化合物标识与实验来源。", "Review protein structures, compound IDs and experimental sources."],
    sources: "UniProt · AlphaFold · PDB · ChEMBL",
    prompts: [
      ["以人血清白蛋白为例，对照 UniProt、PDB 与 AlphaFold 条目，列出序列覆盖、结构来源和置信度指标的含义。", "Compare human serum albumin records in UniProt, PDB and AlphaFold. Explain coverage, sources and confidence metrics."],
      ["核对项目化合物表中咖啡因的 PubChem 与 ChEMBL 标识，将盐型、同义名及疑似重复条目单列。", "Check caffeine identifiers in PubChem and ChEMBL. Separate salts, synonyms and possible duplicates."],
      ["读取已有结构清单，按实验方法分组，标出没有分辨率记录的条目并区分不适用和未报告。", "Group the structure inventory by experimental method. Distinguish missing resolution from cases where it does not apply."],
    ],
    commands: [
      {"name": "/structure-record", "task": ["查阅结构记录", "Structure record"]},
      {"name": "/compound-table", "task": ["整理化合物表", "Compound table"]},
    ],
    skills: [
      "alphafold_database_fetch_and_analyze",
      "pdb_database",
      "uniprot_database",
      "interpro_database",
      "foldseek_structural_search",
      "pymol",
      "chembl_database",
      "pubchem_database",
      "string_database",
    ],
  },
  {
    id: "clinical",
    name: ["临床研究与药物证据", "Clinical & Drug Discovery"],
    category: ["临床与药物", "Clinical"],
    description: ["比对试验终点、药物标签与公开安全报告。", "Compare trial endpoints, drug labels and safety reports."],
    sources: "ClinicalTrials.gov · openFDA · Reactome",
    prompts: [
      ["对照两项已公布的膝关节运动干预试验，列出 NCT 编号、注册主要终点、发表终点和时间差异。", "Compare two published knee exercise trials. List NCT IDs, registered and published endpoints, and timing differences."],
      ["比较公开药物标签与自发报告中同一术语的含义，明确哪些数据缺少分母，不能估计发生率。", "Compare terms in public drug labels and spontaneous reports. Identify missing denominators that prevent rate estimates."],
      ["把综述引用的 Open Targets 关联和 Reactome 通路按来源分类，标明证据类型、数据库版本和待核的原始文献。", "Classify Open Targets associations and Reactome pathways by source. Mark evidence type, version and papers to check."],
    ],
    commands: [
      {"name": "/trial-compare", "task": ["比较试验", "Trial compare"]},
      {"name": "/safety-evidence", "task": ["核验安全证据", "Safety evidence"]},
      {"name": "/pathway-sources", "task": ["追踪通路来源", "Pathway sources"]},
    ],
    skills: [
      "clinical_trials_database",
      "openfda_database",
      "opentargets_database",
      "reactome_database",
    ],
  },
  {
    id: "workspace",
    name: ["课题资料连接", "Research Workspace Connectors"],
    category: ["资料连接", "Connectors"],
    description: ["把个人文献库、团队笔记和代码版本串联起来。", "Connect libraries, team notes and code releases."],
    sources: "Zotero · GitHub · Google Drive · Notion",
    prompts: [
      ["在我选定的 Zotero 集合内找出正文已引用但缺 DOI 的条目，列出候选匹配并保留原库不变。", "Find cited entries without DOIs in the selected Zotero collection. Suggest matches without editing the library."],
      ["比较已授权 GitHub 仓库最近一个发布标签与 Drive 方法说明，整理版本号不一致的段落并附双方链接。", "Compare the latest authorized GitHub release with the Drive methods notes. Link both sources for each version mismatch."],
      ["用选定的 Notion 会议纪要和本地 Obsidian 周报生成待办对照表，保留来源和日期，不向外写入。", "Compare action items in selected Notion minutes and local Obsidian notes. Keep sources and dates without writing back."],
    ],
    commands: [
      {"name": "/library", "task": ["检索文献库", "Library"]},
      {"name": "/project-sources", "task": ["汇总项目来源", "Project sources"]},
      {"name": "/notes-diff", "task": ["比对笔记", "Notes diff"]},
    ],
    skills: [
    ],
  },
  {
    id: "compute",
    name: ["生信与计算", "Bioinformatics & Compute"],
    category: ["计算与整理", "Compute"],
    description: ["整理 CSV 数据字典，审阅缺失值和集群作业回执。", "Review CSV dictionaries, missing values and job receipts."],
    sources: "CSV · Python · R · HPC · Colab",
    prompts: [
      ["审阅我选定的 CSV，生成字段字典、缺失率和重复行报告，把单位冲突放进数据视图等待复核。", "Review the selected CSV. Report field definitions, missingness and duplicate rows. Flag unit conflicts for review."],
      ["比较项目的 Python 和 R 环境清单与上次计算回执，列出版本漂移和无法确认的依赖，不安装软件。", "Compare Python and R environments with the last run. List version drift and unresolved dependencies without installing anything."],
      ["汇总已完成的集群作业日志，按作业号列出运行时长、退出状态和输出文件，标明缺失记录，不提交新任务。", "Summarize completed cluster job logs by job ID, duration, exit status and output. Mark missing records without submitting jobs."],
    ],
    commands: [
      {"name": "/dataset-curate", "task": ["整理数据集", "Dataset curate"]},
      {"name": "/runtime-check", "task": ["检查环境", "Runtime check"]},
      {"name": "/run-receipt", "task": ["读取作业回执", "Run receipt"]},
    ],
    skills: [
      "ncbi_sequence_fetch",
      "protein_sequence_msa",
      "protein_sequence_similarity_search",
      "embl_ebi_ols",
      "quickgo_database",
      "uv",
    ],
  },
];
