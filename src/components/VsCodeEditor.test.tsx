import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { VsCodeEditor } from './VsCodeEditor';
import { CP_LANGUAGE_FILES } from '../lib/cp-templates';

describe('VsCodeEditor', () => {
  it('renders filename tab, zoom controls, template reset, shortcuts drawer, and hotkeys', () => {
    const onChange = vi.fn();
    const onRunSamples = vi.fn();
    const onSubmit = vi.fn();

    const { rerender } = render(
      <VsCodeEditor
        language='cpp'
        value='// initial'
        onChange={onChange}
        onRunSamples={onRunSamples}
        onSubmit={onSubmit}
      />,
    );

    expect(screen.getByText('solution.cpp')).toBeTruthy();
    expect(screen.getByText('CPP')).toBeTruthy();
    expect(screen.getByText('14px')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Increase editor font size' }));
    expect(screen.getByText('15px')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Decrease editor font size' }));
    expect(screen.getByText('14px')).toBeTruthy();

    const textareaBeforeExpand = screen.getByLabelText('Source code') as HTMLTextAreaElement;
    expect(textareaBeforeExpand.rows).toBe(15);
    fireEvent.click(screen.getByRole('button', { name: 'Expand editor' }));
    expect(textareaBeforeExpand.rows).toBe(24);
    fireEvent.click(screen.getByRole('button', { name: 'Compact editor' }));
    expect(textareaBeforeExpand.rows).toBe(15);

    fireEvent.click(screen.getByRole('button', { name: /Shortcuts/ }));
    expect(screen.getByRole('region', { name: 'VS Code editor shortcuts' })).toBeTruthy();
    expect(screen.getByText('Ctrl + /')).toBeTruthy();
    expect(screen.getByText('Toggle line comment')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /Template/ }));
    expect(onChange).toHaveBeenCalledWith(CP_LANGUAGE_FILES.cpp.template);

    const textarea = screen.getByLabelText('Source code');
    fireEvent.keyDown(textarea, { key: 'Enter', ctrlKey: true });
    expect(onRunSamples).toHaveBeenCalledTimes(1);

    fireEvent.keyDown(textarea, { key: 'Enter', ctrlKey: true, shiftKey: true });
    expect(onSubmit).toHaveBeenCalledTimes(1);

    rerender(
      <VsCodeEditor
        language='python'
        value='print(1)'
        onChange={onChange}
        onRunSamples={onRunSamples}
        onSubmit={onSubmit}
      />,
    );
    expect(screen.getByText('solution.py')).toBeTruthy();
    expect(screen.getByText('PY')).toBeTruthy();
  });
});
