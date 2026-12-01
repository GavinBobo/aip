// SPDX-FileCopyrightText: Copyright (c) 2026, NVIDIA CORPORATION & AFFILIATES.
// All rights reserved.
// SPDX-License-Identifier: Apache-2.0

'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';

import {
	parsingApi,
	type ParsingCapabilities,
	type ParsingHealth,
	type ParsingProfile,
	type ParsingTask,
} from '@/api/parsing';
import { Button } from '@/common/Button';
import { Icon, IconName } from '@/common/icons';
import { Spinner } from '@/common/Spinner';
import { ButtonTheme, Size } from '@/enums/button';
import { t } from '@/i18n';

const ELEMENT_LABELS: Record<string, Record<string, string>> = {
	image: { url: 'URL', base64: 'Base64', none: 'Do not output' },
	formula: { latex: 'LaTeX' },
	table: { html: 'HTML', markdown: 'Markdown' },
	cs: { smiles: 'SMILES', image: 'Image' },
};

const formatBytes = (bytes: number): string => {
	if (bytes < 1024) return `${bytes} B`;
	if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
	return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
};

const fileKey = (file: File): string => `${file.name}:${file.size}:${file.lastModified}`;

const IMAGE_NAME = /\.(png|jpe?g|webp|bmp|tiff?)$/i;

const statusClass = (status: string): string => {
	if (status === 'succeeded') return 'bg-emerald-100 text-emerald-700';
	if (status === 'failed') return 'bg-red-100 text-red-700';
	if (status === 'cancelled') return 'bg-zinc-200 text-zinc-600';
	if (status === 'running') return 'bg-[#76b900]/15 text-[#4b7a00]';
	return 'bg-zinc-100 text-secondary';
};

const progressText = (done: number, total: number): string =>
	total > 0 ? `${done}/${total}` : '—';

export const ParsingWorkspace = () => {
	const [capabilities, setCapabilities] = useState<ParsingCapabilities | null>(null);
	const [profiles, setProfiles] = useState<ParsingProfile[]>([]);
	const [health, setHealth] = useState<ParsingHealth | null>(null);
	const [checking, setChecking] = useState(false);
	const [files, setFiles] = useState<File[]>([]);
	const [profile, setProfile] = useState('standard');
	const [engine, setEngine] = useState<'standard' | 'vlm'>('standard');
	const [vlmPrompt, setVlmPrompt] = useState('');
	const [outputFormats, setOutputFormats] = useState<string[]>(['markdown', 'json']);
	const [keepHeaderFooter, setKeepHeaderFooter] = useState(false);
	const [elementFormats, setElementFormats] = useState<Record<string, string>>({});
	const [imageUnderstanding, setImageUnderstanding] = useState(true);
	const [imagePrompt, setImagePrompt] = useState('');
	const [imageMinArea, setImageMinArea] = useState('200000');
	const [pageStart, setPageStart] = useState('');
	const [pageEnd, setPageEnd] = useState('');
	const [submitting, setSubmitting] = useState(false);
	const [task, setTask] = useState<ParsingTask | null>(null);
	const [error, setError] = useState<string | null>(null);
	const [dragging, setDragging] = useState(false);
	const inputRef = useRef<HTMLInputElement>(null);

	useEffect(() => {
		let cancelled = false;
		Promise.all([parsingApi.capabilities(), parsingApi.profiles()]).then(
			([capsResponse, profilesResponse]) => {
				if (cancelled) return;
				if (!capsResponse.error && capsResponse.data) {
					setCapabilities(capsResponse.data);
					setElementFormats(capsResponse.data.element_format_defaults ?? {});
					setVlmPrompt((current) => current || (capsResponse.data?.vlm_prompt ?? ''));
					const image = capsResponse.data.image_understanding;
					if (image) {
						setImageUnderstanding(image.enabled);
						setImagePrompt(image.prompt);
						setImageMinArea(String(image.min_area_px));
					}
				}
				if (!profilesResponse.error && profilesResponse.data) {
					setProfiles(profilesResponse.data);
				}
			},
		);
		return () => {
			cancelled = true;
		};
	}, []);

	const checkHealth = useCallback(async () => {
		setChecking(true);
		const response = await parsingApi.health();
		setChecking(false);
		if (response.error || !response.data) {
			setHealth(null);
			setError(response.message ?? t('Connection failed.'));
			return;
		}
		setHealth(response.data);
	}, []);

	useEffect(() => {
		let cancelled = false;
		parsingApi.health().then((response) => {
			if (cancelled) return;
			if (response.error || !response.data) {
				setHealth(null);
				return;
			}
			setHealth(response.data);
		});
		return () => {
			cancelled = true;
		};
	}, []);

	useEffect(() => {
		const taskId = task?.id;
		const taskStatus = task?.status;
		if (taskId == null || taskStatus == null) return;
		if (!['queued', 'running'].includes(taskStatus)) return;
		const timer = window.setInterval(() => {
			parsingApi.task(taskId).then((response) => {
				if (response.error || !response.data) return;
				setTask(response.data);
			});
		}, 1500);
		return () => window.clearInterval(timer);
	}, [task?.id, task?.status]);

	const addFiles = useCallback(
		(picked: FileList | null) => {
			if (picked == null) return;
			const pickedFiles = Array.from(picked);
			const incoming =
				engine === 'vlm'
					? pickedFiles.filter((file) => IMAGE_NAME.test(file.name))
					: pickedFiles;
			if (engine === 'vlm' && incoming.length < pickedFiles.length) {
				setError(t('VLM parsing accepts images only.'));
			}
			if (incoming.length === 0) return;
			setFiles((current) => {
				const known = new Set(current.map(fileKey));
				return [...current, ...incoming.filter((file) => !known.has(fileKey(file)))];
			});
		},
		[engine],
	);

	const start = async () => {
		if (files.length === 0 || submitting) return;
		setSubmitting(true);
		setError(null);
		setTask(null);
		const form = new FormData();
		for (const file of files) form.append('files', file);
		form.append('profile', profile);
		const vlm = engine === 'vlm';
		form.append(
			'options',
			JSON.stringify({
				engine,
				...(vlm ? { vlm_prompt: vlmPrompt.trim() || undefined } : {}),
				output_formats: outputFormats,
				keep_header_footer: keepHeaderFooter,
				element_formats: elementFormats,
				image_understanding: imageUnderstanding,
				image_prompt: imagePrompt,
				image_min_area_px: Number(imageMinArea) || 0,
			}),
		);
		if (!vlm && pageStart.trim() !== '') form.append('page_start', pageStart.trim());
		if (!vlm && pageEnd.trim() !== '') form.append('page_end', pageEnd.trim());
		const response = await parsingApi.createTask(form);
		setSubmitting(false);
		if (response.error || !response.data) {
			setError(response.message ?? t('Failed to submit the document.'));
			return;
		}
		setTask(response.data);
		setFiles([]);
	};

	const busy = submitting || (task != null && ['queued', 'running'].includes(task.status));
	const serviceOk = health?.ok === true;
	const latestRuns = task?.runs ?? [];

	return (
		<div className="flex h-full min-h-0 flex-col overflow-y-auto bg-white dark:bg-zinc-950">
			<header className="flex flex-wrap items-start justify-between gap-3 border-b border-zinc-200 px-6 py-4 dark:border-zinc-800">
				<div>
					<h1 className="text-base font-semibold text-heading dark:text-zinc-100">
						{t('Parsing Workspace')}
					</h1>
					<p className="mt-1 max-w-3xl text-xs leading-relaxed text-secondary dark:text-zinc-400">
						{engine === 'vlm'
							? t(
									'Upload one or more images. Each image is read by the configured vision model and becomes a durable task.',
								)
							: t(
									'Upload one or more PDFs or images. Each file becomes a durable task with page-level progress, cancel, retry, and a reviewable result.',
								)}
					</p>
				</div>
				<div className="flex items-center gap-2">
					<Link
						href="/parsing/tasks"
						className="text-xs text-[#5c9200] underline dark:text-[#a3e635]"
					>
						{t('Task centre')}
					</Link>
					<Link
						href="/parsing/library"
						className="text-xs text-[#5c9200] underline dark:text-[#a3e635]"
					>
						{t('Result library')}
					</Link>
				</div>
			</header>

			<div className="mx-6 mt-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-zinc-200 px-4 py-3 text-xs dark:border-zinc-700">
				<div className="flex items-center gap-2">
					<span
						className={`h-2 w-2 rounded-full ${
							serviceOk ? 'bg-emerald-500' : 'bg-amber-500'
						}`}
					/>
					<span className="text-body dark:text-zinc-300">
						{health == null
							? t('Checking services…')
							: serviceOk
								? t('Parsing services are healthy.')
								: t('Parsing services need attention.')}
					</span>
					{health != null && (
						<span className="text-secondary dark:text-zinc-500">
							{t('Backend')}: {health.backend.ok ? '✓' : '×'} · {t('Layout')}:{' '}
							{health.layout.ok ? '✓' : '×'}
						</span>
					)}
				</div>
				<div className="flex items-center gap-3">
					<button
						type="button"
						className="text-[#5c9200] underline disabled:opacity-50 dark:text-[#a3e635]"
						disabled={checking}
						onClick={() => void checkHealth()}
					>
						{checking ? t('Checking…') : t('Check services')}
					</button>
					{!serviceOk && (
						<Link className="underline" href="/settings/model-settings">
							{t('Open Model Settings')}
						</Link>
					)}
				</div>
			</div>

			<div className="grid flex-1 gap-5 p-6 lg:grid-cols-[minmax(0,420px)_minmax(0,1fr)]">
				<section className="space-y-4">
					<div
						onDragOver={(event) => {
							event.preventDefault();
							setDragging(true);
						}}
						onDragLeave={() => setDragging(false)}
						onDrop={(event) => {
							event.preventDefault();
							setDragging(false);
							addFiles(event.dataTransfer.files);
						}}
						className={`rounded-xl border-2 border-dashed px-4 transition-colors ${
							files.length === 0 ? 'py-8' : 'py-3'
						} ${
							dragging
								? 'border-[#76b900] bg-[#76b900]/5'
								: 'border-zinc-300 dark:border-zinc-700'
						}`}
					>
						<div className="flex flex-col items-center justify-center gap-2 text-center">
							<span className="flex h-9 w-9 items-center justify-center rounded-full bg-zinc-100 text-secondary dark:bg-zinc-800 dark:text-zinc-300">
								<Icon name={IconName.Spreadsheet} className="h-4 w-4" />
							</span>
							<p className="text-xs text-body dark:text-zinc-300">
								{engine === 'vlm'
									? t('Drop images here, or')
									: t('Drop PDFs or images here, or')}{' '}
								<button
									type="button"
									className="text-[#5c9200] underline dark:text-[#a3e635]"
									onClick={() => inputRef.current?.click()}
								>
									{t('choose files')}
								</button>
							</p>
						</div>

						{files.length > 0 && (
							<div className="mt-3 space-y-2 border-t border-zinc-200 pt-3 dark:border-zinc-700">
								<div className="flex items-center justify-between">
									<h2 className="text-xs font-semibold text-heading dark:text-zinc-100">
										{t('Queue')} · {files.length}
									</h2>
									<button
										type="button"
										className="text-[11px] text-secondary underline disabled:opacity-50 dark:text-zinc-400"
										disabled={busy}
										onClick={() => setFiles([])}
									>
										{t('Clear the queue')}
									</button>
								</div>
								<ul className="max-h-52 space-y-1 overflow-y-auto">
									{files.map((file) => (
										<li
											key={fileKey(file)}
											className="flex items-center gap-2 rounded-md px-2 py-1.5 text-xs"
										>
											<span className="min-w-0 flex-1 truncate">
												{file.name}
											</span>
											<span className="shrink-0 text-[10px] text-secondary dark:text-zinc-500">
												{formatBytes(file.size)}
											</span>
											<button
												type="button"
												aria-label={t('Remove from the queue')}
												className="text-secondary hover:text-red-600 disabled:opacity-50 dark:text-zinc-500"
												disabled={busy}
												onClick={() =>
													setFiles((current) =>
														current.filter(
															(item) =>
																fileKey(item) !== fileKey(file),
														),
													)
												}
											>
												<Icon name={IconName.Close} className="h-3 w-3" />
											</button>
										</li>
									))}
								</ul>
							</div>
						)}

						<input
							ref={inputRef}
							type="file"
							multiple
							accept={
								engine === 'vlm'
									? '.png,.jpg,.jpeg,.webp,.bmp,.tif,.tiff'
									: '.pdf,.png,.jpg,.jpeg,.webp,.bmp,.tif,.tiff'
							}
							className="hidden"
							onChange={(event) => {
								addFiles(event.target.files);
								event.target.value = '';
							}}
						/>
					</div>

					<div className="space-y-2 rounded-lg border border-zinc-200 p-4 dark:border-zinc-700">
						<h2 className="text-xs font-semibold text-heading dark:text-zinc-100">
							{t('Parsing engine')}
						</h2>
						<label className="flex items-start gap-2 text-xs text-heading dark:text-zinc-200">
							<input
								type="radio"
								name="workspace-engine"
								className="mt-0.5"
								disabled={busy}
								checked={engine === 'standard'}
								onChange={() => setEngine('standard')}
							/>
							<span>
								<span className="font-medium">{t('Standard (layout + OCR)')}</span>
								<span className="block text-[10px] text-secondary">
									{t('Layout analysis, recognition and block assembly.')}
								</span>
							</span>
						</label>
						<label className="flex items-start gap-2 text-xs text-heading dark:text-zinc-200">
							<input
								type="radio"
								name="workspace-engine"
								className="mt-0.5"
								disabled={busy}
								checked={engine === 'vlm'}
								onChange={() => {
									setEngine('vlm');
									setFiles((current) =>
										current.filter((file) => IMAGE_NAME.test(file.name)),
									);
								}}
							/>
							<span>
								<span className="font-medium">{t('VLM (images only)')}</span>
								<span className="block text-[10px] text-secondary">
									{t(
										'The configured vision model reads each image directly. PDFs are not supported.',
									)}
								</span>
							</span>
						</label>
						{engine === 'vlm' && (
							<label className="flex flex-col gap-1 text-[11px] text-secondary">
								{t('Image parsing prompt')}
								<textarea
									rows={5}
									value={vlmPrompt}
									disabled={busy}
									onChange={(event) => setVlmPrompt(event.target.value)}
									className="rounded-md border border-zinc-300 bg-white px-2 py-1 text-xs text-body disabled:opacity-50 dark:border-zinc-600 dark:bg-zinc-900"
								/>
								<span className="text-[10px]">
									{t('Sent to the vision model for every image in this task.')}
								</span>
							</label>
						)}
					</div>
					{engine === 'standard' && (
						<div className="space-y-3 rounded-lg border border-zinc-200 p-4 dark:border-zinc-700">
							<h2 className="text-xs font-semibold text-heading dark:text-zinc-100">
								{t('Parsing profile')}
							</h2>
							<select
								value={profile}
								disabled={busy}
								onChange={(event) => setProfile(event.target.value)}
								className="h-9 w-full rounded-md border border-zinc-300 bg-white px-2 text-xs dark:border-zinc-600 dark:bg-zinc-900"
							>
								{profiles.map((item) => (
									<option key={item.name} value={item.name}>
										{item.name} · {item.description}
									</option>
								))}
							</select>
							<div className="grid grid-cols-2 gap-2">
								<label className="flex flex-col gap-1 text-[11px] text-secondary">
									{t('Start page')}
									<input
										type="number"
										min={1}
										value={pageStart}
										onChange={(event) => setPageStart(event.target.value)}
										placeholder={t('optional')}
										className="h-8 rounded-md border border-zinc-300 bg-white px-2 text-xs text-body dark:border-zinc-600 dark:bg-zinc-900"
									/>
								</label>
								<label className="flex flex-col gap-1 text-[11px] text-secondary">
									{t('End page')}
									<input
										type="number"
										min={1}
										value={pageEnd}
										onChange={(event) => setPageEnd(event.target.value)}
										placeholder={t('optional')}
										className="h-8 rounded-md border border-zinc-300 bg-white px-2 text-xs text-body dark:border-zinc-600 dark:bg-zinc-900"
									/>
								</label>
							</div>

							<h2 className="pt-1 text-xs font-semibold text-heading dark:text-zinc-100">
								{t('Output')}
							</h2>
							<div className="flex flex-wrap gap-4 text-xs">
								{(capabilities?.output_formats ?? ['markdown', 'json']).map(
									(format) => (
										<label key={format} className="flex items-center gap-1.5">
											<input
												type="checkbox"
												checked={outputFormats.includes(format)}
												onChange={(event) =>
													setOutputFormats((current) =>
														event.target.checked
															? [...current, format]
															: current.filter(
																	(item) => item !== format,
																),
													)
												}
											/>
											{format}
										</label>
									),
								)}
								<label className="flex items-center gap-1.5">
									<input
										type="checkbox"
										checked={keepHeaderFooter}
										onChange={(event) =>
											setKeepHeaderFooter(event.target.checked)
										}
									/>
									{t('Keep header and footer')}
								</label>
							</div>

							<h2 className="pt-1 text-xs font-semibold text-heading dark:text-zinc-100">
								{t('Image understanding')}
							</h2>
							<div className="space-y-2 rounded-lg border border-zinc-200 p-3 dark:border-zinc-700">
								<label className="flex items-center gap-1.5 text-xs">
									<input
										type="checkbox"
										checked={imageUnderstanding}
										onChange={(event) =>
											setImageUnderstanding(event.target.checked)
										}
									/>
									{t('Interpret images above the pixel-area threshold')}
								</label>
								<label className="flex flex-col gap-1 text-[11px] text-secondary">
									{t('Minimum pixel area')}
									<input
										type="number"
										min={0}
										value={imageMinArea}
										disabled={!imageUnderstanding}
										onChange={(event) => setImageMinArea(event.target.value)}
										className="h-8 rounded-md border border-zinc-300 bg-white px-2 text-xs text-body disabled:opacity-50 dark:border-zinc-600 dark:bg-zinc-900"
									/>
								</label>
								<label className="flex flex-col gap-1 text-[11px] text-secondary">
									{t('Image interpretation prompt')}
									<textarea
										rows={3}
										value={imagePrompt}
										disabled={!imageUnderstanding}
										onChange={(event) => setImagePrompt(event.target.value)}
										className="rounded-md border border-zinc-300 bg-white px-2 py-1 text-xs text-body disabled:opacity-50 dark:border-zinc-600 dark:bg-zinc-900"
									/>
								</label>
							</div>

							<h2 className="pt-1 text-xs font-semibold text-heading dark:text-zinc-100">
								{t('Element formats')}
							</h2>
							<div className="grid grid-cols-2 gap-2">
								{Object.entries(capabilities?.element_formats ?? {}).map(
									([element, values]) => (
										<label key={element} className="flex flex-col gap-1">
											<span className="text-[11px] text-secondary">
												{element}
											</span>
											<select
												value={elementFormats[element] ?? values[0]}
												onChange={(event) =>
													setElementFormats((current) => ({
														...current,
														[element]: event.target.value,
													}))
												}
												className="h-8 rounded-md border border-zinc-300 bg-white px-2 text-xs dark:border-zinc-600 dark:bg-zinc-900"
											>
												{values.map((value) => (
													<option key={value} value={value}>
														{t(
															ELEMENT_LABELS[element]?.[value] ??
																value,
														)}
													</option>
												))}
											</select>
										</label>
									),
								)}
							</div>
						</div>
					)}

					<div className="flex items-center gap-3">
						<Button
							theme={ButtonTheme.Primary}
							size={Size.REGULAR}
							loading={submitting}
							disabled={
								files.length === 0 ||
								busy ||
								outputFormats.length === 0 ||
								(health != null &&
									(engine === 'vlm' ? health.backend.ok !== true : !health.ok))
							}
							onClick={() => void start()}
						>
							{submitting ? t('Submitting…') : t('Start parsing')}
						</Button>
						{task != null && (
							<span className="text-[11px] text-secondary">
								{t('Status')}: {t(task.status)}
							</span>
						)}
					</div>

					{error != null && (
						<div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[11px] text-red-700 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-300">
							{error}
						</div>
					)}
				</section>

				<section className="flex min-h-[420px] min-w-0 flex-col rounded-lg border border-zinc-200 dark:border-zinc-700">
					<div className="flex items-center justify-between gap-2 border-b border-zinc-200 px-4 py-2 dark:border-zinc-700">
						<h2 className="text-xs font-semibold text-heading dark:text-zinc-100">
							{task?.name ?? t('Current task')}
						</h2>
						{task != null && (
							<div className="flex items-center gap-2">
								<span
									className={`rounded px-2 py-0.5 text-[10px] ${statusClass(task.status)}`}
								>
									{t(task.status)}
								</span>
								{['queued', 'running'].includes(task.status) && (
									<Button
										theme={ButtonTheme.Secondary}
										size={Size.SMALL}
										onClick={() =>
											void parsingApi.cancelTask(task.id).then((response) => {
												if (!response.error && response.data)
													setTask(response.data);
											})
										}
									>
										{t('Cancel')}
									</Button>
								)}
								<Link
									href={`/parsing/tasks/${encodeURIComponent(task.id)}`}
									className="text-[11px] text-[#5c9200] underline dark:text-[#a3e635]"
								>
									{t('Open task')}
								</Link>
							</div>
						)}
					</div>
					<div className="min-h-0 flex-1 overflow-y-auto p-4 text-xs">
						{task == null ? (
							<div className="space-y-3 text-secondary dark:text-zinc-500">
								<p>
									{t(
										'Choose files and start parsing. Progress and results will appear here.',
									)}
								</p>
								{latestRuns.length === 0 && (
									<div className="rounded-lg border border-dashed border-zinc-300 p-6 text-center dark:border-zinc-700">
										<Icon
											name={IconName.Spreadsheet}
											className="mx-auto mb-2 h-5 w-5 opacity-50"
										/>
										<p>{t('No parsing task yet.')}</p>
									</div>
								)}
							</div>
						) : (
							<div className="space-y-3">
								<div className="flex flex-wrap items-center gap-3 text-[11px] text-secondary">
									<span>
										{t('Files')}:{' '}
										{task.completed_documents + task.failed_documents}/
										{task.total_documents}
									</span>
									<span>
										{t('Profile')}: {task.profile}
									</span>
									{busy && <Spinner />}
								</div>
								<div className="divide-y divide-zinc-100 rounded-lg border border-zinc-200 dark:divide-zinc-800 dark:border-zinc-700">
									{task.documents.map((document) => {
										const run = task.runs
											.filter((item) => item.document_id === document.id)
											.sort((a, b) =>
												(a.created ?? '').localeCompare(b.created ?? ''),
											)
											.at(-1);
										return (
											<div
												key={document.id}
												className="flex flex-wrap items-center gap-2 px-3 py-2.5"
											>
												<div className="min-w-0 flex-1">
													<p className="truncate text-xs font-medium text-heading dark:text-zinc-100">
														{document.file_name}
													</p>
													<p className="mt-0.5 truncate text-[10px] text-secondary dark:text-zinc-500">
														{document.error_message ??
															(document.progress_total > 0
																? `${document.stage ?? t('processing')} · ${document.progress_percent}% · ${progressText(
																		document.progress_done,
																		document.progress_total,
																	)}`
																: t('queuing'))}
													</p>
												</div>
												<span
													className={`rounded px-1.5 py-0.5 text-[10px] ${statusClass(
														document.status,
													)}`}
												>
													{t(document.status)}
												</span>
												{document.status === 'failed' && (
													<button
														type="button"
														className="text-[11px] text-[#5c9200] underline dark:text-[#a3e635]"
														onClick={() =>
															void parsingApi
																.retryDocument(document.id)
																.then((response) => {
																	if (
																		!response.error &&
																		response.data
																	) {
																		setTask(response.data);
																	}
																})
														}
													>
														{t('Retry')}
													</button>
												)}
												{run?.status === 'succeeded' && (
													<Link
														href={`/parsing/library/${encodeURIComponent(run.id)}`}
														className="text-[11px] text-[#5c9200] underline dark:text-[#a3e635]"
													>
														{t('Open result')}
													</Link>
												)}
											</div>
										);
									})}
								</div>
								{task.failed_documents > 0 && (
									<p className="text-[11px] text-amber-700 dark:text-amber-300">
										{t(
											'Some files failed. Retry them individually from this list.',
										)}
									</p>
								)}
							</div>
						)}
					</div>
				</section>
			</div>
		</div>
	);
};
