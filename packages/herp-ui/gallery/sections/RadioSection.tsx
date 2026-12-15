import * as React from "react";
import { Radio, RadioGroup } from "../../src";
import { Tile, TileGrid, TileGroup } from "../Tile";

/**
 * @file Gallery section of the herp-ui RadioGroup and Radio: a column with a heading, radios with a
 * description under the label (the next steps after a save), a row, a disabled radio, a disabled
 * group, and a controlled tile that prints the chosen value.
 */

type Step = "none" | "menu" | "list";

function StepsTile(props: { name: string; disabled?: boolean; withDescriptions?: boolean }) {
    const [step, setStep] = React.useState<Step>("none");
    return (
        <Tile name={props.name}>
            <RadioGroup<Step> label="Next steps" value={step} onValueChange={setStep} disabled={props.disabled}>
                <Radio value="none" label="No action" />
                <Radio
                    value="menu"
                    label="Create menu point"
                    description={props.withDescriptions ? "Adds a menu point that opens this form." : undefined}
                />
                <Radio
                    value="list"
                    label="Open the list"
                    description={props.withDescriptions ? "Shows the list of all forms." : undefined}
                />
            </RadioGroup>
        </Tile>
    );
}

function RowTile() {
    const [mode, setMode] = React.useState<"create" | "existing">("create");
    return (
        <Tile name="row" note={`Value: ${mode}`}>
            <RadioGroup<"create" | "existing"> aria-label="Menu entry" row value={mode} onValueChange={setMode}>
                <Radio value="create" label="Create new" />
                <Radio value="existing" label="Use existing" />
            </RadioGroup>
        </Tile>
    );
}

function DisabledRadioTile() {
    const [unit, setUnit] = React.useState("piece");
    return (
        <Tile name="One radio disabled">
            <RadioGroup label="Unit" value={unit} onValueChange={setUnit}>
                <Radio value="piece" label="Piece" />
                <Radio value="metre" label="Metre" />
                <Radio value="roll" label="Roll" disabled />
            </RadioGroup>
        </Tile>
    );
}

export function RadioSection() {
    return (
        <TileGroup title="States">
            <TileGrid>
                <StepsTile name="Column with heading" />
                <StepsTile name="With descriptions" withDescriptions />
                <RowTile />
                <DisabledRadioTile />
                <StepsTile name="disabled group" disabled withDescriptions />
            </TileGrid>
        </TileGroup>
    );
}
