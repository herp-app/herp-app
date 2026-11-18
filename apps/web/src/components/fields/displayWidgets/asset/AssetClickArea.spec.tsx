import { describe, it, expect, vi } from 'vitest';
import { createPortal } from 'react-dom';
import { fireEvent, render, screen } from '../../../../../test/util/test-utils';
import AssetClickArea from './AssetClickArea';

/**
 * @file Specs of AssetClickArea: clicks and double-clicks on a tile, and inside a portalled viewer,
 * reach the tile's own handler but never the surrounding row.
 */

describe('AssetClickArea', () => {
    it('keeps a click and a double-click on the tile away from the row', () => {
        const rowClick = vi.fn();
        const rowDoubleClick = vi.fn();
        const tileClick = vi.fn();
        render(
            <div onClick={rowClick} onDoubleClick={rowDoubleClick}>
                <AssetClickArea><button onClick={tileClick}>tile</button></AssetClickArea>
            </div>,
        );
        fireEvent.click(screen.getByText('tile'));
        fireEvent.doubleClick(screen.getByText('tile'));
        expect(tileClick).toHaveBeenCalledTimes(1);
        expect(rowClick).not.toHaveBeenCalled();
        expect(rowDoubleClick).not.toHaveBeenCalled();
    });

    it('keeps clicks inside a portalled viewer away from the row', () => {
        const rowDoubleClick = vi.fn();
        render(
            <div onDoubleClick={rowDoubleClick}>
                <AssetClickArea>{createPortal(<div>viewer</div>, document.body)}</AssetClickArea>
            </div>,
        );
        fireEvent.doubleClick(screen.getByText('viewer'));
        expect(rowDoubleClick).not.toHaveBeenCalled();
    });
});
